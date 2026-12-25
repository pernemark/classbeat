import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

/** The small label over a part of the start screens (ADR 0043: sentence case). */
export const EYEBROW = 'm-0 text-xs font-semibold text-muted'

/** The card surface of the start screens. */
export const FIELD_CARD = 'flex min-w-0 flex-col gap-3 rounded-3xl border border-line bg-surface p-4'

/** A card with a label over its content ("Music from", when MOWL is not connected). */
export function FieldCard({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <section className={cn(FIELD_CARD, className)}>
      <h2 className={EYEBROW}>{title}</h2>
      {children}
    </section>
  )
}
