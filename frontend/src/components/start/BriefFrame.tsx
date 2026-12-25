import type { ReactNode } from 'react'

/**
 * The brief: the words' label over one box with a 2 px edge of ink (ADR 0043 section 2). The box is
 * the text area itself, so it takes the page's focus ring.
 */
export function BriefFrame({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-2 [&_label]:text-[1.0625rem] [&_label]:font-semibold">{children}</div>
}

/** The classes of the brief's text area: a larger box and size than other fields. */
export const BRIEF_AREA = 'rounded-lg px-3.5 py-3 text-lg leading-snug'
