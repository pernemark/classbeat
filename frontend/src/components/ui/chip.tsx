import { Check, CircleAlert, TriangleAlert } from 'lucide-react'
import type { ButtonHTMLAttributes, HTMLAttributes } from 'react'
import { cn } from '../../lib/cn'

// Status has no colour of its own (ADR 0043 section 2): the word, an icon and the weight of the edge.
const tones = {
  neutral: 'border border-transparent bg-raised text-text',
  ok: 'border border-line bg-surface text-text',
  warn: 'border-2 border-text bg-surface font-semibold text-text',
  bad: 'border-[3px] border-text bg-surface font-bold text-text',
} as const

const icons = { neutral: null, ok: Check, warn: TriangleAlert, bad: CircleAlert } as const

/**
 * A status label (not interactive). A toned label carries its tone's icon; `dot` adds a small dot to a
 * neutral one. Both are decoration: the text carries the meaning.
 */
export function Chip({
  tone = 'neutral',
  dot = false,
  className,
  children,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: keyof typeof tones; dot?: boolean }) {
  const Icon = icons[tone]
  return (
    <span
      className={cn('inline-flex items-center gap-1.5 rounded-sm border-solid px-2.5 py-1 text-[0.8125rem] font-medium', tones[tone], className)}
      {...props}
    >
      {Icon !== null ? <Icon aria-hidden="true" size={14} strokeWidth={2.5} className="shrink-0" /> : null}
      {dot && Icon === null ? <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-current" /> : null}
      {children}
    </span>
  )
}

/** A choice chip: a real button that reports its state with aria-pressed. */
export function ChipButton({
  pressed,
  className,
  children,
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-pressed'> & { pressed: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      className={cn(
        'edge-control inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md px-4 text-[0.9375rem] font-medium transition-colors duration-150',
        pressed ? 'bg-selected text-on-selected' : 'bg-bg text-text hover:bg-raised',
        className,
      )}
      {...props}
    >
      {pressed ? <Check aria-hidden="true" size={16} strokeWidth={3} className="shrink-0" /> : null}
      {children}
    </button>
  )
}
