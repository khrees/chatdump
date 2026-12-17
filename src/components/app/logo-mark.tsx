import { cn } from '@/lib/utils'

interface LogoMarkProps {
  className?: string
  'aria-hidden'?: boolean
}

/**
 * chatdump "Turn Stack" geometric mark: two offset conversation-turn pills
 * resolving into a single unified Markdown slab. Uses the app's CSS tokens so
 * it adapts automatically between light and dark themes.
 */
export function LogoMark({ className, 'aria-hidden': ariaHidden = true }: LogoMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden={ariaHidden}
      className={cn('h-4.5 w-4.5', className)}
    >
      <path
        d="M30.5 10 H48.5 A5.5 5.5 0 0 1 54 15.5 V19.5 A1.5 1.5 0 0 1 52.5 21 H30.5 A5.5 5.5 0 0 1 25 15.5 A5.5 5.5 0 0 1 30.5 10 Z"
        className="fill-accent/35 dark:fill-accent/50"
      />
      <path
        d="M15.5 26 H38.5 A5.5 5.5 0 0 1 44 31.5 A5.5 5.5 0 0 1 38.5 37 H11.5 A1.5 1.5 0 0 1 10 35.5 V31.5 A5.5 5.5 0 0 1 15.5 26 Z"
        className="fill-accent"
      />
      <rect x="10" y="42" width="44" height="12" rx="3" className="fill-ink" />
    </svg>
  )
}
