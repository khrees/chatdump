import { useState } from 'react'
import { Bot, Check, Copy, MessageSquarePlus, Shield, User, Wrench } from 'lucide-react'
import { renderBlock } from '@/lib/render'
import type { ContentBlock, NormalizedConversation } from '@/lib/types'
import { cn } from '@/lib/utils'
import {
  copyText,
  messageMarkdown,
  type ParsedTranscript,
  type TranscriptMessage,
} from '@/lib/transcript'
import { GenUiView } from './genui-view'
import { MarkdownBlocks } from './markdown-view'

interface MessageCardProps {
  message: TranscriptMessage
  richBlocks?: ContentBlock[]
  sourceUrl?: string
  selected: boolean
  selectionMode: boolean
  active: boolean
  onToggleSelect: (index: number) => void
  onAskAbout: (message: TranscriptMessage) => void
  onCopied: () => void
}

function MessageBlocksView({
  blocks,
  sourceUrl,
}: {
  blocks: ContentBlock[]
  sourceUrl: string
}) {
  const runs: Array<
    | { kind: 'markdown'; content: string }
    | { kind: 'genui'; block: Extract<ContentBlock, { kind: 'genui' }> }
  > = []

  const mdBuffer: string[] = []
  const flushMarkdown = () => {
    if (mdBuffer.length === 0) return
    const joined = mdBuffer.join('\n\n').trim()
    if (joined) {
      runs.push({ kind: 'markdown', content: joined })
    }
    mdBuffer.length = 0
  }

  for (const block of blocks) {
    if (block.kind === 'genui') {
      flushMarkdown()
      runs.push({ kind: 'genui', block })
    } else {
      const rendered = renderBlock(block, sourceUrl).trim()
      if (rendered) {
        mdBuffer.push(rendered)
      }
    }
  }
  flushMarkdown()

  return (
    <>
      {runs.map((run, idx) =>
        run.kind === 'genui' ? (
          <GenUiView key={`genui-${idx}`} node={run.block.node} />
        ) : (
          <MarkdownBlocks key={`md-${idx}`} content={run.content} />
        ),
      )}
    </>
  )
}

function MessageCard({
  message,
  richBlocks,
  sourceUrl,
  selected,
  selectionMode,
  active,
  onToggleSelect,
  onAskAbout,
  onCopied,
}: MessageCardProps) {
  const [copied, setCopied] = useState(false)

  async function handleCopy(e: React.MouseEvent) {
    e.stopPropagation()
    const ok = await copyText(messageMarkdown(message))
    if (ok) {
      setCopied(true)
      onCopied()
      window.setTimeout(() => setCopied(false), 1500)
    }
  }

  return (
    <article
      id={`turn-${message.index}`}
      data-turn-index={message.index}
      data-role={message.role}
      className={cn(
        'chat-message group/msg scroll-mt-20 transition-[border-color,box-shadow,background-color] duration-150',
        selected && 'ring-2 ring-accent/60',
        active && !selected && 'ring-1 ring-line-strong',
      )}
    >
      <div className="chat-message-header select-none justify-between">
        <div className="flex min-w-0 items-center gap-2">
          <label
            className={cn(
              'flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded border transition-opacity',
              selected
                ? 'border-accent bg-accent text-white opacity-100'
                : selectionMode
                  ? 'border-line-strong bg-paper-solid opacity-100 hover:border-accent'
                  : 'border-line-strong bg-paper-solid opacity-0 hover:border-accent group-hover/msg:opacity-100 focus-within:opacity-100',
            )}
            title={selected ? 'Deselect message' : 'Select message'}
          >
            <input
              type="checkbox"
              checked={selected}
              onChange={() => onToggleSelect(message.index)}
              aria-label={`Select message ${message.index + 1} (${message.label})`}
              className="sr-only"
            />
            {selected ? <Check className="h-3 w-3 stroke-[3]" aria-hidden="true" /> : null}
          </label>

          {message.role === 'user' ? (
            <User aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          ) : message.role === 'assistant' ? (
            <Bot aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <Shield aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          )}
          <span className="truncate">{message.label}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1 opacity-100 sm:opacity-0 sm:transition-opacity sm:group-hover/msg:opacity-100 sm:focus-within:opacity-100">
          <button
            type="button"
            onClick={handleCopy}
            title="Copy message as Markdown"
            aria-label={`Copy message ${message.index + 1}`}
            className="inline-flex h-6 items-center gap-1 rounded px-1.5 font-sans text-[0.7rem] font-medium normal-case tracking-normal text-ink-soft transition-colors hover:bg-paper-solid-inset hover:text-ink"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-500" aria-hidden="true" />
                <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" aria-hidden="true" />
                <span className="hidden sm:inline">Copy</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onAskAbout(message)}
            title="Quote this message in Chat"
            aria-label={`Ask about message ${message.index + 1}`}
            className="inline-flex h-6 items-center gap-1 rounded px-1.5 font-sans text-[0.7rem] font-medium normal-case tracking-normal text-ink-soft transition-colors hover:bg-accent/10 hover:text-accent"
          >
            <MessageSquarePlus className="h-3 w-3" aria-hidden="true" />
            <span className="hidden sm:inline">Ask</span>
          </button>
        </div>
      </div>

      <div className="chat-message-body markdown-preview">
        {richBlocks && richBlocks.some((b) => b.kind === 'genui') ? (
          <MessageBlocksView blocks={richBlocks} sourceUrl={sourceUrl ?? ''} />
        ) : (
          <MarkdownBlocks content={message.content} />
        )}
      </div>
    </article>
  )
}

function parseToolActivityNote(content: string): {
  primary: string
  detail?: string
} {
  const cleaned = content
    .trim()
    .replace(/^[_*]+|[_*]+$/g, '')
    .replace(/\.$/, '')
    .trim()
  const match = /^(\d+\s+tool calls?)\s*\(([^)]+)\)$/i.exec(cleaned)
  if (match) {
    return {
      primary: match[1]!,
      detail: match[2]!.trim(),
    }
  }
  return { primary: cleaned || 'Tool activity' }
}

function ToolActivityRow({ message }: { message: TranscriptMessage }) {
  const { primary, detail } = parseToolActivityNote(message.content)

  return (
    <div
      id={`turn-${message.index}`}
      data-role="tool"
      role="note"
      aria-label={detail ? `${primary}, ${detail}` : primary}
      className="chat-tool-activity scroll-mt-20"
    >
      <span className="chat-tool-activity-icon" aria-hidden="true">
        <Wrench className="h-3.5 w-3.5" />
      </span>
      <span className="font-mono text-[0.72rem] font-semibold tracking-[0.04em] text-ink-muted tabular-nums">
        {primary}
      </span>
      {detail ? (
        <>
          <span aria-hidden="true" className="text-ink-soft/60">
            ·
          </span>
          <span className="text-[0.74rem] text-ink-soft">{detail}</span>
        </>
      ) : null}
    </div>
  )
}

interface TranscriptProps {
  conversation?: NormalizedConversation
  markdown: string
  parsed: ParsedTranscript
  viewMode: 'preview' | 'source'
  selectedIndices: Set<number>
  activeTurnIndex: number | null
  onToggleSelect: (index: number) => void
  onAskAbout: (message: TranscriptMessage) => void
  onCopiedMessage: () => void
}

export function Transcript({
  conversation,
  markdown,
  parsed,
  viewMode,
  selectedIndices,
  activeTurnIndex,
  onToggleSelect,
  onAskAbout,
  onCopiedMessage,
}: TranscriptProps) {
  if (viewMode === 'source') {
    return (
      <pre className="output-surface m-0 whitespace-pre-wrap font-mono text-[0.84rem] leading-[1.68] text-ink">
        {markdown}
      </pre>
    )
  }

  if (parsed.messages.length === 0) {
    return (
      <div className="output-surface markdown-preview leading-[1.68] text-ink">
        <MarkdownBlocks content={markdown} />
      </div>
    )
  }

  const selectionMode = selectedIndices.size > 0
  const visibleConversationMessages = conversation?.messages.filter(
    (m) => m.role !== 'system',
  )
  const canUseRichBlocks =
    Boolean(visibleConversationMessages) &&
    visibleConversationMessages!.length === parsed.messages.length &&
    visibleConversationMessages!.every((m, idx) => m.role === parsed.messages[idx]?.role)

  return (
    <div className="mx-auto w-full max-w-[72ch]">
      <div className="chat-messages-list flex flex-col gap-3">
        {parsed.messages.map((msg) =>
          msg.role === 'tool' ? (
            <ToolActivityRow key={msg.index} message={msg} />
          ) : (
            <MessageCard
              key={msg.index}
              message={msg}
              richBlocks={
                canUseRichBlocks
                  ? visibleConversationMessages![msg.index]?.blocks
                  : undefined
              }
              sourceUrl={conversation?.sourceUrl}
              selected={selectedIndices.has(msg.index)}
              selectionMode={selectionMode}
              active={activeTurnIndex === msg.index}
              onToggleSelect={onToggleSelect}
              onAskAbout={onAskAbout}
              onCopied={onCopiedMessage}
            />
          ),
        )}
      </div>
    </div>
  )
}

export function TranscriptSkeleton({ status }: { status: string }) {
  return (
    <div className="mx-auto grid w-full max-w-[72ch] gap-4 py-2">
      <div className="flex items-center gap-2.5 px-1 text-xs font-medium text-ink-soft">
        <span className="h-2 w-2 animate-pulse rounded-full bg-accent" />
        <span className="font-mono uppercase tracking-[0.12em]">{status}</span>
      </div>
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="animate-pulse overflow-hidden rounded-xl border border-line bg-paper-elevated"
        >
          <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
            <div className="h-3.5 w-3.5 rounded bg-line-strong" />
            <div className="h-3 w-20 rounded bg-line-strong" />
          </div>
          <div className="grid gap-2.5 p-4">
            <div className="h-3.5 w-5/6 rounded bg-line" />
            <div className="h-3.5 w-full rounded bg-line" />
            <div className="h-3.5 w-2/3 rounded bg-line" />
          </div>
        </div>
      ))}
    </div>
  )
}
