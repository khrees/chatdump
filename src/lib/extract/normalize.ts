import type { CodeBlock, ContentBlock, FileBlock, ImageBlock, MessageRole, NormalizedConversation, NormalizedMessage } from '../types'
import { parseChatGptGenUiBlocks } from '../chatgpt-genui'
import { createChatGptShareFileApiUrl } from '../chatgpt-images'
import { looksLikeMappingConversation, looksLikeMessagesConversation } from './candidates'
import { asRecord, compactBlocks, normalizeTimestamp, readFirstString, readNestedString, readString, textBlock } from './utils'

export function normalizeConversationCandidate(
  candidate: unknown,
  sourceUrl: string,
  pageTitle: string,
): NormalizedConversation | null {
  if (looksLikeMappingConversation(candidate)) {
    return normalizeMappingConversation(
      candidate as Record<string, unknown>,
      sourceUrl,
      pageTitle,
    )
  }

  if (looksLikeMessagesConversation(candidate)) {
    return normalizeMessagesConversation(
      candidate as Record<string, unknown>,
      sourceUrl,
      pageTitle,
    )
  }

  return null
}

function normalizeMappingConversation(
  candidate: Record<string, unknown>,
  sourceUrl: string,
  pageTitle: string,
): NormalizedConversation | null {
  const mappingValue = candidate.mapping

  if (!mappingValue || typeof mappingValue !== 'object' || Array.isArray(mappingValue)) {
    return null
  }

  const mapping = mappingValue as Record<string, Record<string, unknown>>
  const orderedIds: string[] = []
  const visited = new Set<string>()

  const roots = Object.entries(mapping)
    .filter(([, node]) => {
      const parent = typeof node.parent === 'string' ? node.parent : undefined
      return !parent || !mapping[parent]
    })
    .map(([id]) => id)

  function walk(id: string) {
    if (visited.has(id) || !mapping[id]) {
      return
    }

    visited.add(id)
    orderedIds.push(id)

    const children = Array.isArray(mapping[id].children)
      ? mapping[id].children.filter((child): child is string => typeof child === 'string')
      : []

    for (const child of children) {
      walk(child)
    }
  }

  for (const rootId of roots) {
    walk(rootId)
  }

  for (const id of Object.keys(mapping)) {
    walk(id)
  }

  const messages = normalizeRawMessageSequence(
    orderedIds.map((id) => ({
      fallbackId: id,
      raw: mapping[id].message,
    })),
  )

  if (messages.length === 0) {
    return null
  }

  return {
    conversationId:
      readString(candidate.conversation_id) ?? readString(candidate.id) ?? undefined,
    createdAt:
      normalizeTimestamp(candidate.create_time) ??
      normalizeTimestamp(candidate.created_at) ??
      messages[0]?.createdAt,
    messages,
    sourceUrl,
    title:
      readString(candidate.title) ??
      readString(candidate.name) ??
      pageTitle,
  }
}

function normalizeMessagesConversation(
  candidate: Record<string, unknown>,
  sourceUrl: string,
  pageTitle: string,
): NormalizedConversation | null {
  const messageList = candidate.messages

  if (!Array.isArray(messageList)) {
    return null
  }

  const sharedPostImageUrl = extractSharedPostImageUrl(candidate)
  const dropReceiverFollowups = candidate.userMessageCount === 0

  const normalized = normalizeRawMessageSequence(
    messageList.map((message, index) => ({
      fallbackId: `message-${index + 1}`,
      raw: message,
    })),
    {
      dropReceiverFollowups,
      sharedPostImageUrl,
    },
  )

  if (normalized.length === 0) {
    return null
  }

  normalized.sort((left, right) => {
    if (!left.createdAt || !right.createdAt) {
      return 0
    }

    return left.createdAt.localeCompare(right.createdAt)
  })

  return {
    conversationId:
      readString(candidate.conversation_id) ?? readString(candidate.id) ?? undefined,
    createdAt:
      normalizeTimestamp(candidate.create_time) ??
      normalizeTimestamp(candidate.created_at) ??
      normalized[0]?.createdAt,
    messages: normalized,
    sourceUrl,
    title:
      readString(candidate.title) ??
      readString(candidate.name) ??
      pageTitle,
  }
}

const REDACTED_PLUGIN_OUTPUT_TEXT = 'The output of this plugin was redacted.'

interface PendingToolRun {
  createdAt?: string
  firstId: string
  hasRedacted: boolean
  invocations: number
  responses: number
}

function normalizeRawMessageSequence(
  entries: Array<{ fallbackId: string; raw: unknown }>,
  options?: {
    dropReceiverFollowups?: boolean
    sharedPostImageUrl?: string
  },
): NormalizedMessage[] {
  const messages: NormalizedMessage[] = []
  let pendingToolRun: PendingToolRun | null = null

  const flushToolRun = () => {
    if (!pendingToolRun) {
      return
    }

    if (pendingToolRun.hasRedacted) {
      const count =
        pendingToolRun.invocations > 0
          ? pendingToolRun.invocations
          : pendingToolRun.responses
      if (count > 0) {
        const summary =
          count === 1
            ? '_1 tool call (output redacted)._'
            : `_${count} tool calls (outputs redacted)._`
        messages.push({
          blocks: [textBlock(summary)],
          createdAt: pendingToolRun.createdAt,
          id: `${pendingToolRun.firstId}-tool-summary`,
          role: 'tool',
        })
      }
    }

    pendingToolRun = null
  }

  for (const { fallbackId, raw } of entries) {
    const step = classifyRawMessage(raw, fallbackId, options)

    if (step.kind === 'skip') {
      continue
    }

    if (step.kind === 'redacted-tool') {
      if (!pendingToolRun) {
        pendingToolRun = {
          createdAt: step.createdAt,
          firstId: step.id,
          hasRedacted: step.isRedacted,
          invocations: step.isInvocation ? 1 : 0,
          responses: step.isResponse ? 1 : 0,
        }
      } else {
        if (step.isRedacted) {
          pendingToolRun.hasRedacted = true
        }
        if (step.isInvocation) {
          pendingToolRun.invocations += 1
        }
        if (step.isResponse) {
          pendingToolRun.responses += 1
        }
        if (!pendingToolRun.createdAt && step.createdAt) {
          pendingToolRun.createdAt = step.createdAt
        }
      }
      continue
    }

    flushToolRun()
    messages.push(step.message)
  }

  flushToolRun()
  return messages
}

type ClassifiedMessageStep =
  | { kind: 'skip' }
  | {
      createdAt?: string
      id: string
      isInvocation: boolean
      isRedacted: boolean
      isResponse: boolean
      kind: 'redacted-tool'
    }
  | { kind: 'message'; message: NormalizedMessage }

function classifyRawMessage(
  candidate: unknown,
  fallbackId: string,
  options?: {
    dropReceiverFollowups?: boolean
    sharedPostImageUrl?: string
  },
): ClassifiedMessageStep {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return { kind: 'skip' }
  }

  const message = candidate as Record<string, unknown>
  if (options?.dropReceiverFollowups && isReceiverFollowupsOnlyMessage(message)) {
    return { kind: 'skip' }
  }

  const metadata = asRecord(message.metadata)
  const author = asRecord(message.author)
  const rawRole = (
    readString(author?.role) ??
    readString(message.role) ??
    readString(message.author_role) ??
    ''
  ).toLowerCase()
  const recipient = readString(message.recipient)
  const isVisuallyHidden = metadata?.is_visually_hidden_from_conversation === true
  const isRedacted = metadata?.is_redacted === true
  const isMessageFragment = metadata?.is_message_fragment === true
  const isToolRecipient =
    typeof recipient === 'string' && recipient.toLowerCase() !== 'all'
  const isToolInvocation = rawRole === 'assistant' && isToolRecipient
  const isToolResponse = rawRole === 'tool'

  const blocks = compactBlocks([
    ...extractMessageBlocks(message),
    ...extractPublicGeneratedImages(message, options?.sharedPostImageUrl),
    ...extractAttachments(message),
  ])

  const isRedactedPlaceholder = isRedactedPluginPlaceholder(blocks)
  const createdAt =
    normalizeTimestamp(message.create_time) ??
    normalizeTimestamp(message.created_at) ??
    undefined
  const id = readString(message.id) ?? fallbackId

  if (isToolInvocation || isToolResponse) {
    const hasRenderableMedia = blocks.some(
      (block) =>
        (block.kind === 'image' && Boolean(block.url)) || block.kind === 'file',
    )

    if (
      !hasRenderableMedia &&
      (isRedacted ||
        isRedactedPlaceholder ||
        (isToolInvocation && blocks.length === 0))
    ) {
      return {
        createdAt,
        id,
        isInvocation: isToolInvocation,
        isRedacted: isRedacted || isRedactedPlaceholder,
        isResponse: isToolResponse,
        kind: 'redacted-tool',
      }
    }
  } else {
    if (isVisuallyHidden || isRedacted || isMessageFragment) {
      return { kind: 'skip' }
    }
  }

  if (blocks.length === 0) {
    return { kind: 'skip' }
  }

  const role = normalizeRole(message)

  if (shouldDropMessage(role, blocks)) {
    return { kind: 'skip' }
  }

  return {
    kind: 'message',
    message: {
      authorName: normalizeAuthorName(message),
      blocks,
      createdAt,
      id,
      role,
    },
  }
}

function isRedactedPluginPlaceholder(blocks: ContentBlock[]): boolean {
  return (
    blocks.length > 0 &&
    blocks.every(
      (block) =>
        block.kind === 'text' && block.text.trim() === REDACTED_PLUGIN_OUTPUT_TEXT,
    )
  )
}

function extractMessageBlocks(message: Record<string, unknown>): ContentBlock[] {
  const blocks: ContentBlock[] = []
  const content = asRecord(message.content) ?? asRecord(message.message)
  const genuiComponents = asRecord(message.metadata)?.genui_components

  if (typeof message.content === 'string') {
    blocks.push(...parseChatGptGenUiBlocks(message.content, genuiComponents))
  }

  if (typeof message.text === 'string') {
    blocks.push(...parseChatGptGenUiBlocks(message.text, genuiComponents))
  }

  if (!content) {
    return blocks
  }

  const contentType = readString(content.content_type) ?? readString(content.type)

  if (contentType === 'code') {
    const codeText =
      readString(content.text) ??
      readString(content.code) ??
      readFirstString(content.parts) ??
      ''

    if (looksLikeDallECodeBlock(codeText)) {
      blocks.push(textBlock('[DALL-E Image Generated]'))
    } else {
      blocks.push({
        code: codeText,
        kind: 'code',
        language: readString(content.language),
      } satisfies CodeBlock)
    }

    return blocks
  }

  for (const part of readParts(content)) {
    blocks.push(...normalizePart(part, genuiComponents))
  }

  if (blocks.length === 0) {
    if (typeof content.text === 'string') {
      blocks.push(...parseChatGptGenUiBlocks(content.text, genuiComponents))
    } else if (Array.isArray(content.text)) {
      for (const part of content.text) {
        if (typeof part === 'string') {
          blocks.push(...parseChatGptGenUiBlocks(part, genuiComponents))
        }
      }
    }
  }

  return blocks
}

function readParts(content: Record<string, unknown>): unknown[] {
  if (Array.isArray(content.parts)) {
    return content.parts
  }

  if (typeof content.text === 'string') {
    return [content.text]
  }

  if (Array.isArray(content.text)) {
    return content.text
  }

  return []
}

function normalizePart(part: unknown, genuiComponents?: unknown): ContentBlock[] {
  if (typeof part === 'string') {
    return parseChatGptGenUiBlocks(part, genuiComponents)
  }

  if (!part || typeof part !== 'object' || Array.isArray(part)) {
    return []
  }

  const record = part as Record<string, unknown>
  const type = readString(record.content_type) ?? readString(record.type)
  const imageBlock = normalizeImageRecord(record, type)

  if (imageBlock) {
    return [imageBlock]
  }

  if (type === 'code') {
    const codeText =
      readString(record.text) ??
      readString(record.code) ??
      readFirstString(record.parts) ??
      ''

    if (looksLikeDallEParameters(record) || looksLikeDallECodeBlock(codeText)) {
      return [textBlock('[DALL-E Image Generated]')]
    }
    return [
      {
        code: codeText,
        kind: 'code',
        language: readString(record.language),
      } satisfies CodeBlock,
    ]
  }

  if (type === 'file') {
    return [
      {
        kind: 'file',
        name: readString(record.name) ?? 'attachment',
        url: readString(record.url),
      } satisfies FileBlock,
    ]
  }

  if (typeof record.text === 'string') {
    return [textBlock(record.text)]
  }

  if (Array.isArray(record.parts)) {
    return record.parts.flatMap((nested) => normalizePart(nested))
  }

  if (looksLikeDallEParameters(record)) {
    const size = readString(record.size) ?? record.size
    const prompt = readString(record.prompt)
    if (prompt) {
      return [textBlock(`[DALL-E: ${prompt}]`)]
    }
    return [textBlock(`[DALL-E Image: ${size}]`)]
  }

  return []
}

function normalizeImageRecord(
  record: Record<string, unknown>,
  type?: string,
): ImageBlock | null {
  const mimeType =
    readString(record.mime_type) ??
    readString(record.mimeType) ??
    readString(record.contentType)
  const url =
    readString(record.url) ??
    readString(record.download_url) ??
    readString(record.downloadUrl) ??
    readString(record.image_url) ??
    readString(record.imageUrl) ??
    readString(record.src) ??
    readNestedString(record, [
      ['metadata', 'url'],
      ['metadata', 'download_url'],
      ['metadata', 'downloadUrl'],
      ['metadata', 'image_url'],
      ['metadata', 'imageUrl'],
      ['asset', 'url'],
      ['asset', 'download_url'],
      ['asset', 'downloadUrl'],
      ['asset', 'image_url'],
      ['asset', 'imageUrl'],
      ['file', 'url'],
      ['file', 'download_url'],
      ['file', 'downloadUrl'],
    ])
  const assetPointer =
    readString(record.asset_pointer) ??
    readString(record.assetPointer) ??
    readNestedString(record, [
      ['asset', 'asset_pointer'],
      ['asset', 'assetPointer'],
      ['metadata', 'asset_pointer'],
      ['metadata', 'assetPointer'],
    ])
  const isImageLike =
    type === 'image' ||
    type === 'image_url' ||
    type === 'image_asset_pointer' ||
    mimeType?.startsWith('image/') === true ||
    Boolean(url) ||
    Boolean(assetPointer)

  if (!isImageLike) {
    return null
  }

  const label =
    readString(record.alt) ??
    readString(record.name) ??
    readString(record.label) ??
    readString(record.title) ??
    readString(record.file_name) ??
    readString(record.filename) ??
    (assetPointer ? 'Generated image' : undefined)

  return {
    alt: readString(record.alt) ?? label,
    kind: 'image',
    label,
    url,
  }
}

function looksLikeDallEParameters(record: Record<string, unknown>): boolean {
  const keys = Object.keys(record)
  const hasSizeField = keys.includes('size')
  const hasNField = keys.includes('n')
  const hasPromptField = keys.includes('prompt')
  const hasRevisionsField = keys.includes('revisions')
  const hasStyleField = keys.includes('style')
  return (
    (hasSizeField && hasNField) ||
    hasPromptField ||
    hasRevisionsField ||
    hasStyleField
  )
}

function looksLikeDallECodeBlock(codeText: string): boolean {
  if (!codeText.trim()) return false
  try {
    const parsed = JSON.parse(codeText)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return false
    }
    const keys = Object.keys(parsed)
    return (
      (keys.includes('size') && keys.includes('n')) ||
      keys.includes('prompt') ||
      keys.includes('revisions') ||
      keys.includes('style')
    )
  } catch {
    return false
  }
}

function extractSharedPostImageUrl(candidate: Record<string, unknown>): string | undefined {
  const sharedContent = asRecord(candidate.sharedContent)
  const shareImages = asRecord(sharedContent?.shareImages)
  const raw =
    readString(sharedContent?.ogImageUrl) ??
    readString(shareImages?.secureUrl) ??
    readString(shareImages?.ogImage)
  if (!raw) return undefined
  if (
    raw.includes('/backend-api/estuary/public_content/') ||
    raw.includes('.oaiusercontent.com/')
  ) {
    return raw
  }
  return undefined
}

function isReceiverFollowupsOnlyMessage(message: Record<string, unknown>): boolean {
  const source = asRecord(message.source)
  const refs = source?.references
  if (!Array.isArray(refs) || refs.length === 0) return false
  return refs.every(
    (ref) => asRecord(asRecord(ref)?.data)?.source === 'image_receiver_followups',
  )
}

function extractPublicGeneratedImages(
  message: Record<string, unknown>,
  sharedPostImageUrl?: string,
): ImageBlock[] {
  const list = message.publicGeneratedImages
  if (!Array.isArray(list) || list.length === 0) return []

  const blocks: ImageBlock[] = []
  for (const item of list) {
    const entry = asRecord(item)
    if (!entry) continue

    const title = readString(entry.title)
    const label = title || 'Generated image'
    const file = asRecord(entry.file)
    const fileId = readString(file?.fileId)
    const publicShareId = readString(file?.publicShareId)
    const publicPostId = readString(file?.publicPostId)

    let url = readString(entry.url)
    if (!url && publicShareId && fileId) {
      url = createChatGptShareFileApiUrl(publicShareId, fileId)
    } else if (!url && publicPostId && sharedPostImageUrl) {
      url = sharedPostImageUrl
    }

    blocks.push({
      alt: label,
      kind: 'image',
      label,
      url,
    })
  }
  return blocks
}

function extractAttachments(message: Record<string, unknown>): ContentBlock[] {
  const attachmentCollections = [
    message.attachments,
    asRecord(message.metadata)?.attachments,
  ]

  const blocks: ContentBlock[] = []

  for (const collection of attachmentCollections) {
    if (!Array.isArray(collection)) {
      continue
    }

    for (const entry of collection) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        continue
      }

      const attachment = entry as Record<string, unknown>
      const name =
        readString(attachment.name) ??
        readString(attachment.filename) ??
        readString(attachment.display_name) ??
        'attachment'
      const url =
        readString(attachment.url) ??
        readString(attachment.download_url) ??
        readString(attachment.downloadUrl) ??
        readString(attachment.image_url) ??
        readString(attachment.imageUrl)
      const mimeType =
        readString(attachment.mime_type) ??
        readString(attachment.mimeType) ??
        readString(attachment.contentType)

      if (mimeType?.startsWith('image/')) {
        blocks.push({
          alt: name,
          kind: 'image',
          label: name,
          url,
        } satisfies ImageBlock)
      } else {
        blocks.push({
          kind: 'file',
          name,
          url,
        } satisfies FileBlock)
      }
    }
  }

  return blocks
}

function normalizeRole(message: Record<string, unknown>): MessageRole {
  const author = asRecord(message.author)
  const rawRole =
    readString(author?.role) ??
    readString(message.role) ??
    readString(message.author_role) ??
    'unknown'

  switch (rawRole.toLowerCase()) {
    case 'assistant':
      return 'assistant'
    case 'system':
      return 'system'
    case 'user':
    case 'human':
      return 'user'
    default:
      return 'unknown'
  }
}

function shouldDropMessage(role: MessageRole, blocks: ContentBlock[]): boolean {
  if (role !== 'unknown') {
    return false
  }

  return blocks.every((block) => {
    if (block.kind === 'image') {
      return !block.url
    }

    if (block.kind === 'text') {
      return block.text === '[DALL-E Image Generated]'
    }

    return false
  })
}

function normalizeAuthorName(message: Record<string, unknown>): string | undefined {
  const author = asRecord(message.author)
  return (
    readString(author?.name) ??
    readString(asRecord(message.metadata)?.model_slug) ??
    undefined
  )
}
