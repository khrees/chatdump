import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Info,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import type { GenUiNode } from '@/lib/types'
import { MarkdownBlocks } from './markdown-view'

const GAP_SCALE: Record<string, string> = {
  '0': 'gap-0',
  '1': 'gap-1.5',
  '2': 'gap-2.5',
  '3': 'gap-4',
  '4': 'gap-5',
  '5': 'gap-6',
  '6': 'gap-7',
}

const PADDING_SCALE: Record<string, string> = {
  '0': 'p-0',
  '1': 'p-2',
  '2': 'p-3',
  '3': 'p-4',
  '4': 'p-5',
  '5': 'p-6',
}

const RADIUS_SCALE: Record<string, string> = {
  sm: 'rounded-md',
  md: 'rounded-lg',
  lg: 'rounded-xl',
  xl: 'rounded-2xl',
  full: 'rounded-full',
}

const BADGE_COLORS: Record<string, string> = {
  success:
    'border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  warning:
    'border-amber-500/25 bg-amber-500/12 text-amber-700 dark:text-amber-300',
  danger:
    'border-rose-500/25 bg-rose-500/12 text-rose-700 dark:text-rose-300',
  error:
    'border-rose-500/25 bg-rose-500/12 text-rose-700 dark:text-rose-300',
  info:
    'border-sky-500/25 bg-sky-500/12 text-sky-700 dark:text-sky-300',
  accent:
    'border-accent/25 bg-accent/12 text-accent',
}

const TITLE_SIZES: Record<string, string> = {
  '2xl': 'text-[1.35rem] leading-tight tracking-[-0.025em]',
  xl: 'text-[1.08rem] leading-snug tracking-[-0.015em]',
  lg: 'text-[1rem] leading-snug tracking-[-0.01em]',
  md: 'text-[0.94rem] leading-snug',
  sm: 'text-[0.86rem] leading-snug',
}

const TEXT_SIZES: Record<string, string> = {
  xs: 'text-[0.76rem] leading-relaxed',
  sm: 'text-[0.84rem] leading-relaxed',
  md: 'text-[0.92rem] leading-relaxed',
  lg: 'text-[1rem] leading-relaxed',
}

const TEXT_COLORS: Record<string, string> = {
  secondary: 'text-ink-muted',
  muted: 'text-ink-soft',
  subtle: 'text-ink-soft',
  success: 'text-emerald-600 dark:text-emerald-400',
  warning: 'text-amber-600 dark:text-amber-400',
  danger: 'text-rose-600 dark:text-rose-400',
  info: 'text-sky-600 dark:text-sky-400',
}

const WEIGHT_CLASSES: Record<string, string> = {
  normal: 'font-normal',
  medium: 'font-medium',
  semibold: 'font-semibold',
  bold: 'font-bold',
}

function parseAspectRatio(value: string | undefined): string | undefined {
  if (!value) return undefined
  const match = /^(\d+)\s*[:/]\s*(\d+)$/.exec(value.trim())
  if (!match) return undefined
  return `${match[1]} / ${match[2]}`
}

function parseSafeMaxWidth(value: string | undefined): string | undefined {
  if (!value) return undefined
  const trimmed = value.trim()
  if (/^\d+(?:\.\d+)?(?:px|rem|em|%)$/.test(trimmed)) {
    return trimmed
  }
  return undefined
}

function renderIcon(name: string | undefined, size: string | undefined, color: string | undefined) {
  const key = (name ?? '').toLowerCase()
  const sizeClass =
    size === 'sm' ? 'h-3.5 w-3.5' : size === 'lg' ? 'h-5 w-5' : 'h-4 w-4'
  const colorClass = TEXT_COLORS[(color ?? '').toLowerCase()] ?? 'text-ink-soft'
  const cls = cn(sizeClass, colorClass, 'shrink-0')

  switch (key) {
    case 'arrow-down-up':
    case 'arrow-up-down':
      return <ArrowUpDown className={cls} aria-hidden="true" />
    case 'arrow-down':
      return <ArrowDown className={cls} aria-hidden="true" />
    case 'arrow-up':
      return <ArrowUp className={cls} aria-hidden="true" />
    case 'arrow-right':
      return <ArrowRight className={cls} aria-hidden="true" />
    case 'arrow-left':
      return <ArrowLeft className={cls} aria-hidden="true" />
    case 'arrow-left-right':
      return <ArrowLeftRight className={cls} aria-hidden="true" />
    case 'check':
      return <Check className={cls} aria-hidden="true" />
    case 'check-circle':
      return <CheckCircle2 className={cls} aria-hidden="true" />
    case 'chevron-down':
      return <ChevronDown className={cls} aria-hidden="true" />
    case 'chevron-right':
      return <ChevronRight className={cls} aria-hidden="true" />
    case 'info':
      return <Info className={cls} aria-hidden="true" />
    case 'warning':
    case 'alert-triangle':
      return <AlertTriangle className={cls} aria-hidden="true" />
    case 'x':
      return <X className={cls} aria-hidden="true" />
    default:
      return null
  }
}

function GenUiNodeView({ node }: { node: GenUiNode }) {
  if (node.kind === 'text') {
    return (
      <div className="genui-markdown min-w-0 max-w-full">
        <MarkdownBlocks content={node.text} />
      </div>
    )
  }

  const tag = node.tag.toLowerCase()
  const attrs = node.attrs

  switch (tag) {
    case 'divider':
      return <hr className="genui-divider my-0 border-0 border-t border-line" />

    case 'icon':
      return (
        <span className="inline-flex items-center justify-center py-0.5">
          {renderIcon(attrs.name, attrs.size, attrs.color)}
        </span>
      )

    case 'badge': {
      const colorClass =
        BADGE_COLORS[(attrs.color ?? '').toLowerCase()] ??
        'border-line-strong bg-paper-inset text-ink-muted'
      const text = extractPlainText(node.children)
      return (
        <span
          className={cn(
            'inline-flex w-fit items-center rounded-full border px-2.5 py-0.5 font-sans text-[0.72rem] font-semibold leading-snug tracking-[0.01em]',
            colorClass,
          )}
        >
          {text}
        </span>
      )
    }

    case 'title': {
      const sizeClass =
        TITLE_SIZES[(attrs.size ?? '').toLowerCase()] ?? TITLE_SIZES.lg
      const weightClass =
        WEIGHT_CLASSES[(attrs.weight ?? '').toLowerCase()] ?? 'font-semibold'
      const text = extractPlainText(node.children)
      return (
        <div className={cn('text-ink', sizeClass, weightClass)}>{text}</div>
      )
    }

    case 'text': {
      const sizeClass =
        TEXT_SIZES[(attrs.size ?? '').toLowerCase()] ?? TEXT_SIZES.sm
      const colorClass =
        TEXT_COLORS[(attrs.color ?? '').toLowerCase()] ?? 'text-ink'
      const weightClass =
        WEIGHT_CLASSES[(attrs.weight ?? '').toLowerCase()] ?? 'font-normal'
      const alignClass =
        attrs.textAlign === 'center'
          ? 'text-center'
          : attrs.textAlign === 'right'
            ? 'text-right'
            : undefined
      const text = extractPlainText(node.children)
      const isUppercaseKicker =
        attrs.size === 'xs' &&
        attrs.weight === 'medium' &&
        text.length > 0 &&
        text === text.toUpperCase()
      return (
        <div
          className={cn(
            sizeClass,
            colorClass,
            weightClass,
            alignClass,
            isUppercaseKicker && 'tracking-[0.08em]',
          )}
        >
          {text}
        </div>
      )
    }

    case 'asyncimage': {
      const src = attrs.src
      const alt = attrs.alt || attrs.query || 'Illustration'
      const aspectRatio = parseAspectRatio(attrs.aspectRatio)
      const maxWidth = parseSafeMaxWidth(attrs.maxWidth) ?? '104px'
      const href = attrs.sourceUrl || attrs.fullsizeUrl || src

      if (!src) {
        return (
          <div
            style={{ aspectRatio, width: maxWidth, maxWidth: '100%' }}
            className="flex shrink-0 items-center justify-center rounded-xl border border-line bg-paper-inset p-2 text-center text-[0.68rem] leading-tight text-ink-soft"
          >
            {alt}
          </div>
        )
      }

      const img = (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          referrerPolicy="no-referrer"
          style={{ aspectRatio }}
          className="genui-async-image block w-full rounded-xl border border-line bg-paper-inset object-cover"
        />
      )

      return (
        <div
          style={{ width: maxWidth, maxWidth: '100%' }}
          className="shrink-0 overflow-hidden"
        >
          {href ? (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="block no-underline transition-opacity hover:opacity-90"
              title={alt}
            >
              {img}
            </a>
          ) : (
            img
          )}
        </div>
      )
    }

    case 'row': {
      const align = (attrs.align ?? '').toLowerCase()
      const alignClass =
        align === 'center'
          ? 'items-center'
          : align === 'end'
            ? 'items-end'
            : 'items-start'
      const gapClass = GAP_SCALE[attrs.gap ?? '2'] ?? 'gap-3'
      const isBadgeRow =
        node.children.length > 0 &&
        node.children.every(
          (c) => c.kind === 'element' && c.tag.toLowerCase() === 'badge',
        )

      return (
        <div
          className={cn(
            'flex',
            isBadgeRow ? 'flex-wrap' : 'flex-col sm:flex-row',
            alignClass,
            gapClass,
          )}
        >
          {node.children.map((child, idx) => (
            <GenUiNodeView key={idx} node={child} />
          ))}
        </div>
      )
    }

    case 'grid': {
      const cols = Math.max(1, Math.min(4, Number.parseInt(attrs.columns ?? '2', 10) || 2))
      const colsClass =
        cols === 1
          ? 'grid-cols-1'
          : cols === 2
            ? 'grid-cols-1 sm:grid-cols-2'
            : cols === 3
              ? 'grid-cols-1 sm:grid-cols-3'
              : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
      const gapClass = GAP_SCALE[attrs.gap ?? '2'] ?? 'gap-2.5'
      return (
        <div className={cn('grid w-full', colsClass, gapClass)}>
          {node.children.map((child, idx) => (
            <GenUiNodeView key={idx} node={child} />
          ))}
        </div>
      )
    }

    case 'grid-item':
      return (
        <div className="min-w-0">
          {node.children.map((child, idx) => (
            <GenUiNodeView key={idx} node={child} />
          ))}
        </div>
      )

    default: {
      // box, card, stack, col, column
      const hasBorder = attrs.border === 'true' || tag === 'card'
      const bg = (attrs.background ?? '').toLowerCase()
      const bgClass =
        bg === 'surface-secondary'
          ? 'bg-paper-inset'
          : bg === 'surface'
            ? 'bg-paper-solid/80 dark:bg-paper-elevated'
            : hasBorder
              ? 'bg-paper-raised/60 dark:bg-paper-elevated/70'
              : undefined
      const radiusClass =
        RADIUS_SCALE[(attrs.radius ?? '').toLowerCase()] ??
        (hasBorder || bg ? 'rounded-xl' : undefined)
      const paddingClass =
        PADDING_SCALE[attrs.padding ?? ''] ?? (hasBorder || bg ? 'p-3.5' : undefined)
      const gapClass = GAP_SCALE[attrs.gap ?? '2'] ?? 'gap-2.5'
      const align = (attrs.align ?? '').toLowerCase()
      const alignClass =
        align === 'center'
          ? 'items-center text-center'
          : align === 'end'
            ? 'items-end text-right'
            : undefined
      const flexClass = attrs.flex === '1' ? 'min-w-0 flex-1' : 'w-full'

      return (
        <div
          className={cn(
            'flex flex-col',
            flexClass,
            gapClass,
            alignClass,
            hasBorder && 'border border-line-strong',
            bgClass,
            radiusClass,
            paddingClass,
          )}
        >
          {node.children.map((child, idx) => (
            <GenUiNodeView key={idx} node={child} />
          ))}
        </div>
      )
    }
  }
}

function extractPlainText(nodes: GenUiNode[]): string {
  return nodes
    .map((n) => (n.kind === 'text' ? n.text : extractPlainText(n.children)))
    .filter(Boolean)
    .join(' ')
    .trim()
}

export function GenUiView({ node }: { node: GenUiNode }) {
  return (
    <div className="genui-root my-1">
      <GenUiNodeView node={node} />
    </div>
  )
}
