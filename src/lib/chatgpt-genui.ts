import type { ContentBlock, GenUiBlock, GenUiNode, TextBlock } from './types'
import { cleanChatGptText } from './extract/utils'

const GENUI_TAG_NAMES = new Set([
  'asyncimage',
  'badge',
  'box',
  'card',
  'col',
  'column',
  'divider',
  'grid',
  'grid-item',
  'icon',
  'row',
  'stack',
  'text',
  'title',
])

const VOID_GENUI_TAGS = new Set(['asyncimage', 'divider', 'icon'])

const CANONICAL_TAG_MAP: Record<string, string> = {
  asyncimage: 'AsyncImage',
  badge: 'badge',
  box: 'box',
  card: 'card',
  col: 'col',
  column: 'column',
  divider: 'divider',
  grid: 'grid',
  'grid-item': 'grid-item',
  icon: 'icon',
  row: 'row',
  stack: 'stack',
  text: 'text',
  title: 'title',
}

const GENUI_DETECTION_RE =
  /<(?:AsyncImage|badge|box|card|col|column|divider|grid|grid-item|icon|row|stack|text|title)(?=[\s/>])/

const ICON_UNICODE_MAP: Record<string, string> = {
  'arrow-down': '↓',
  'arrow-down-up': '⇅',
  'arrow-left': '←',
  'arrow-left-right': '⇄',
  'arrow-right': '→',
  'arrow-up': '↑',
  'arrow-up-down': '⇅',
  check: '✓',
  'check-circle': '✓',
  'chevron-down': '⌄',
  'chevron-right': '›',
  info: 'ℹ',
  warning: '⚠',
  'alert-triangle': '⚠',
  x: '✕',
}

interface ResolvedAsyncImageMeta {
  endIndex?: number
  fullsizeUrl?: string
  sourceUrl?: string
  src?: string
  startIndex?: number
}

interface ParsedTagToken {
  attrs: Record<string, string>
  end: number
  isClosing: boolean
  isSelfClosing: boolean
  start: number
  tag: string
}

export function hasChatGptGenUiMarkup(text: string): boolean {
  return GENUI_DETECTION_RE.test(text)
}

export function parseChatGptGenUiBlocks(
  rawText: string,
  genuiComponents?: unknown,
): ContentBlock[] {
  const normalized = rawText.replace(/\r\n/g, '\n')

  if (!hasChatGptGenUiMarkup(normalized)) {
    const cleaned = cleanChatGptText(normalized).trim()
    return cleaned ? [{ kind: 'text', text: cleaned }] : []
  }

  const asyncImages = extractAsyncImageMetadata(genuiComponents)
  const usedAsyncImageIndices = new Set<number>()

  const blocks: ContentBlock[] = []
  let cursor = 0
  let textStart = 0

  const pushTextSlice = (from: number, to: number) => {
    const slice = cleanChatGptText(normalized.slice(from, to)).trim()
    if (slice) {
      blocks.push({
        kind: 'text',
        text: slice,
      } satisfies TextBlock)
    }
  }

  let inFence = false
  let fenceMarker = ''

  while (cursor < normalized.length) {
    // Track fenced code blocks at line starts
    if (cursor === 0 || normalized[cursor - 1] === '\n') {
      const lineEnd = normalized.indexOf('\n', cursor)
      const line =
        lineEnd === -1 ? normalized.slice(cursor) : normalized.slice(cursor, lineEnd)
      const trimmed = line.trimStart()

      if (/^(?:```+|~~~+)/.test(trimmed)) {
        const marker = trimmed.slice(0, 3)
        if (!inFence) {
          inFence = true
          fenceMarker = marker
        } else if (trimmed.startsWith(fenceMarker)) {
          inFence = false
          fenceMarker = ''
        }
        cursor = lineEnd === -1 ? normalized.length : lineEnd + 1
        continue
      }

      if (!inFence) {
        const leadingSpaces = line.length - trimmed.length
        const tagStart = cursor + leadingSpaces
        if (normalized[tagStart] === '<') {
          const openTag = readGenUiTag(normalized, tagStart)
          if (openTag && !openTag.isClosing) {
            const parsed = parseElementFromOpenTag(
              normalized,
              openTag,
              asyncImages,
              usedAsyncImageIndices,
            )
            if (parsed) {
              pushTextSlice(textStart, cursor)
              blocks.push({
                kind: 'genui',
                node: parsed.node,
              } satisfies GenUiBlock)
              cursor = parsed.end
              // Advance past trailing whitespace on the closing line
              while (
                cursor < normalized.length &&
                (normalized[cursor] === ' ' || normalized[cursor] === '\t')
              ) {
                cursor += 1
              }
              if (normalized[cursor] === '\n') {
                cursor += 1
              }
              textStart = cursor
              continue
            }
          }
        }
      }

      cursor = lineEnd === -1 ? normalized.length : lineEnd + 1
      continue
    }

    cursor += 1
  }

  pushTextSlice(textStart, normalized.length)

  if (blocks.length === 0) {
    return normalized.trim() ? [{ kind: 'text', text: normalized }] : []
  }

  return blocks
}

function parseElementFromOpenTag(
  source: string,
  openTag: ParsedTagToken,
  asyncImages: ResolvedAsyncImageMeta[],
  usedAsyncImageIndices: Set<number>,
): { end: number; node: GenUiNode } | null {
  const attrs = { ...openTag.attrs }

  if (openTag.tag === 'AsyncImage') {
    const resolved = matchAsyncImageMetadata(
      openTag.start,
      openTag.end,
      asyncImages,
      usedAsyncImageIndices,
    )
    if (resolved?.src && !attrs.src) attrs.src = resolved.src
    if (resolved?.fullsizeUrl && !attrs.fullsizeUrl) {
      attrs.fullsizeUrl = resolved.fullsizeUrl
    }
    if (resolved?.sourceUrl && !attrs.sourceUrl) {
      attrs.sourceUrl = resolved.sourceUrl
    }
  }

  if (openTag.isSelfClosing || VOID_GENUI_TAGS.has(openTag.tag.toLowerCase())) {
    return {
      end: openTag.end,
      node: {
        attrs,
        children: [],
        kind: 'element',
        tag: openTag.tag,
      },
    }
  }

  const children: GenUiNode[] = []
  let cursor = openTag.end
  let textStart = openTag.end

  const flushText = (endIndex: number) => {
    const raw = source.slice(textStart, endIndex)
    const dedented = cleanChatGptText(dedentBlockText(raw)).trim()
    if (dedented) {
      children.push({ kind: 'text', text: dedented })
    }
  }

  while (cursor < source.length) {
    const ltIndex = source.indexOf('<', cursor)
    if (ltIndex === -1) {
      // Unclosed tag: abort so caller treats it as raw text
      return null
    }

    const token = readGenUiTag(source, ltIndex)
    if (!token) {
      cursor = ltIndex + 1
      continue
    }

    if (token.isClosing) {
      if (token.tag.toLowerCase() === openTag.tag.toLowerCase()) {
        flushText(token.start)
        return {
          end: token.end,
          node: {
            attrs,
            children,
            kind: 'element',
            tag: openTag.tag,
          },
        }
      }
      // Mismatched closing tag
      return null
    }

    const child = parseElementFromOpenTag(
      source,
      token,
      asyncImages,
      usedAsyncImageIndices,
    )
    if (!child) {
      cursor = ltIndex + 1
      continue
    }

    flushText(token.start)
    children.push(child.node)
    cursor = child.end
    textStart = child.end
  }

  return null
}

function readGenUiTag(source: string, start: number): ParsedTagToken | null {
  if (source[start] !== '<') {
    return null
  }

  let index = start + 1
  let isClosing = false

  if (source[index] === '/') {
    isClosing = true
    index += 1
  }

  const nameStart = index
  while (index < source.length && /[A-Za-z0-9_-]/.test(source[index] ?? '')) {
    index += 1
  }

  const rawName = source.slice(nameStart, index)
  const lowerName = rawName.toLowerCase()
  if (!rawName || !GENUI_TAG_NAMES.has(lowerName)) {
    return null
  }

  const canonicalTag = CANONICAL_TAG_MAP[lowerName] ?? rawName

  if (isClosing) {
    while (index < source.length && /\s/.test(source[index] ?? '')) {
      index += 1
    }
    if (source[index] !== '>') {
      return null
    }
    return {
      attrs: {},
      end: index + 1,
      isClosing: true,
      isSelfClosing: false,
      start,
      tag: canonicalTag,
    }
  }

  // Must be followed by whitespace, `/`, or `>`
  const nextChar = source[index]
  if (nextChar && !/[\s/>]/.test(nextChar)) {
    return null
  }

  const attrs: Record<string, string> = {}

  while (index < source.length) {
    while (index < source.length && /\s/.test(source[index] ?? '')) {
      index += 1
    }

    if (source[index] === '/' && source[index + 1] === '>') {
      return {
        attrs,
        end: index + 2,
        isClosing: false,
        isSelfClosing: true,
        start,
        tag: canonicalTag,
      }
    }

    if (source[index] === '>') {
      return {
        attrs,
        end: index + 1,
        isClosing: false,
        isSelfClosing: false,
        start,
        tag: canonicalTag,
      }
    }

    const attrNameStart = index
    while (index < source.length && /[A-Za-z0-9_-]/.test(source[index] ?? '')) {
      index += 1
    }
    const attrName = source.slice(attrNameStart, index)
    if (!attrName) {
      return null
    }

    while (index < source.length && /\s/.test(source[index] ?? '')) {
      index += 1
    }

    if (source[index] !== '=') {
      attrs[attrName] = 'true'
      continue
    }

    index += 1 // skip '='
    while (index < source.length && /\s/.test(source[index] ?? '')) {
      index += 1
    }

    const quote = source[index]
    if (quote === '"' || quote === "'") {
      index += 1
      const valStart = index
      while (index < source.length && source[index] !== quote) {
        if (source[index] === '\\' && index + 1 < source.length) {
          index += 2
          continue
        }
        index += 1
      }
      if (source[index] !== quote) {
        return null
      }
      attrs[attrName] = source.slice(valStart, index)
      index += 1
    } else if (quote === '{') {
      index += 1
      let depth = 1
      const valStart = index
      while (index < source.length && depth > 0) {
        if (source[index] === '{') depth += 1
        else if (source[index] === '}') depth -= 1
        if (depth > 0) index += 1
      }
      if (depth !== 0) {
        return null
      }
      attrs[attrName] = source.slice(valStart, index).trim()
      index += 1
    } else {
      const valStart = index
      while (index < source.length && !/[\s/>]/.test(source[index] ?? '')) {
        index += 1
      }
      attrs[attrName] = source.slice(valStart, index)
    }
  }

  return null
}

function dedentBlockText(raw: string): string {
  const lines = raw.split('\n')
  while (lines.length > 0 && !lines[0]?.trim()) {
    lines.shift()
  }
  while (lines.length > 0 && !lines[lines.length - 1]?.trim()) {
    lines.pop()
  }
  if (lines.length === 0) {
    return ''
  }

  let minIndent = Number.POSITIVE_INFINITY
  for (const line of lines) {
    if (!line.trim()) continue
    const match = /^[ \t]*/.exec(line)
    const indent = match ? match[0].length : 0
    if (indent < minIndent) {
      minIndent = indent
    }
  }

  if (!Number.isFinite(minIndent) || minIndent === 0) {
    return lines.map((l) => l.trimEnd()).join('\n').trim()
  }

  return lines
    .map((line) => (line.trim() ? line.slice(minIndent).trimEnd() : ''))
    .join('\n')
    .trim()
}

function extractAsyncImageMetadata(raw: unknown): ResolvedAsyncImageMeta[] {
  if (!Array.isArray(raw)) {
    return []
  }

  const results: ResolvedAsyncImageMeta[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const record = item as Record<string, unknown>
    if (record.type !== 'async_image') continue

    const safeUrlsRaw = Array.isArray(record.safe_urls) ? record.safe_urls : []
    const urls: string[] = []
    for (const entry of safeUrlsRaw) {
      if (typeof entry === 'string') {
        urls.push(entry)
      } else if (entry && typeof entry === 'object' && 'url' in entry) {
        const u = (entry as { url?: unknown }).url
        if (typeof u === 'string') urls.push(u)
      }
    }

    const httpsUrls = urls.filter((u) => isSafeHttpsUrl(u))
    const inlineImage = httpsUrls.find(
      (u) => isOpenAiStaticImageUrl(u) && u.includes('purpose=inline'),
    )
    const fullsizeImage = httpsUrls.find(
      (u) => isOpenAiStaticImageUrl(u) && u.includes('purpose=fullsize'),
    )
    const anyImage = httpsUrls.find((u) => isOpenAiStaticImageUrl(u))
    const sourceUrl = httpsUrls.find((u) => !isOpenAiStaticImageUrl(u))

    results.push({
      endIndex: typeof record.end_index === 'number' ? record.end_index : undefined,
      fullsizeUrl: fullsizeImage ?? anyImage,
      sourceUrl,
      src: inlineImage ?? fullsizeImage ?? anyImage,
      startIndex:
        typeof record.start_index === 'number' ? record.start_index : undefined,
    })
  }

  return results
}

function matchAsyncImageMetadata(
  start: number,
  end: number,
  items: ResolvedAsyncImageMeta[],
  used: Set<number>,
): ResolvedAsyncImageMeta | null {
  // 1. Exact index match
  for (let i = 0; i < items.length; i++) {
    if (used.has(i)) continue
    const item = items[i]!
    if (item.startIndex === start && item.endIndex === end) {
      used.add(i)
      return item
    }
  }

  // 2. Fallback to next unused async_image in document order
  for (let i = 0; i < items.length; i++) {
    if (used.has(i)) continue
    used.add(i)
    return items[i]!
  }

  return null
}

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function isOpenAiStaticImageUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    const host = parsed.hostname.toLowerCase()
    return host === 'images.openai.com' || host.endsWith('.oaiusercontent.com')
  } catch {
    return false
  }
}

// ── Clean Markdown rendering for GenUI AST ─────────────────────────────────

export function renderGenUiNodeToMarkdown(node: GenUiNode): string {
  return renderNode(node).trim()
}

function renderNode(node: GenUiNode): string {
  if (node.kind === 'text') {
    return node.text.trim()
  }

  const tag = node.tag.toLowerCase()

  switch (tag) {
    case 'divider':
      return '---'

    case 'icon': {
      const name = (node.attrs.name ?? '').toLowerCase()
      return ICON_UNICODE_MAP[name] ?? ''
    }

    case 'asyncimage': {
      const alt = node.attrs.alt || node.attrs.query || 'Image'
      const src = node.attrs.src
      if (src) {
        return `![${alt}](${src})`
      }
      return `[Image: ${alt}]`
    }

    case 'badge': {
      const inner = renderInlineChildren(node.children)
      return inner ? `\`${inner}\`` : ''
    }

    case 'title': {
      const inner = renderInlineChildren(node.children)
      if (!inner) return ''
      const size = (node.attrs.size ?? '').toLowerCase()
      if (size === '2xl') return `### ${inner}`
      return `**${inner}**`
    }

    case 'text': {
      const inner = renderInlineChildren(node.children)
      if (!inner) return ''
      if (node.attrs.color === 'secondary' && node.attrs.size === 'xs') {
        return `_${inner}_`
      }
      return inner
    }

    case 'row': {
      // Badge-only rows stay on one compact line
      const nonEmptyChildren = node.children.filter((c) => renderNode(c).length > 0)
      if (
        nonEmptyChildren.length > 0 &&
        nonEmptyChildren.every((c) => c.kind === 'element' && c.tag.toLowerCase() === 'badge')
      ) {
        return nonEmptyChildren.map((c) => renderNode(c)).join(' · ')
      }

      return nonEmptyChildren.map((c) => renderNode(c)).filter(Boolean).join('\n\n')
    }

    case 'grid': {
      const items = node.children.map((child) => renderGridItem(child)).filter(Boolean)
      if (items.length === 0) return ''
      const allSingleLine = items.every((item) => !item.includes('\n'))
      if (allSingleLine) {
        return items.map((item) => `- ${item}`).join('\n')
      }
      return items.join('\n\n')
    }

    case 'grid-item':
      return renderGridItem(node)

    default: {
      // box, card, stack, col, column
      return renderContainerChildren(node.children)
    }
  }
}

function renderGridItem(node: GenUiNode): string {
  const inner =
    node.kind === 'element' && node.tag.toLowerCase() === 'grid-item'
      ? renderContainerChildren(node.children)
      : renderNode(node)
  if (!inner) return ''

  // Collapse simple 2-part card (e.g. **PostgreSQL** + _Products · Institutions..._) to one clean bullet line
  const parts = inner
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
  if (parts.length === 2 && !parts[0]!.includes('\n') && !parts[1]!.includes('\n')) {
    return `${parts[0]} — ${parts[1]}`
  }

  return inner
}

function renderContainerChildren(children: GenUiNode[]): string {
  const parts: string[] = []

  for (let i = 0; i < children.length; i++) {
    const child = children[i]!
    const rendered = renderNode(child)
    if (!rendered) continue

    // Combine a leading <badge> with an immediately following **Title** heading line for cleaner Markdown
    const next = children[i + 1]
    if (
      child.kind === 'element' &&
      child.tag.toLowerCase() === 'badge' &&
      next?.kind === 'text' &&
      /^\*\*[^*\n]+\*\*/.test(next.text.trim())
    ) {
      const nextText = next.text.trim()
      const firstBreak = nextText.indexOf('\n')
      if (firstBreak === -1) {
        parts.push(`${rendered} ${nextText}`)
      } else {
        const firstLine = nextText.slice(0, firstBreak).trim()
        const rest = nextText.slice(firstBreak + 1).trim()
        parts.push(`${rendered} ${firstLine}`)
        if (rest) parts.push(rest)
      }
      i += 1
      continue
    }

    parts.push(rendered)
  }

  return parts.join('\n\n')
}

function renderInlineChildren(children: GenUiNode[]): string {
  return children
    .map((child) => renderNode(child))
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}
