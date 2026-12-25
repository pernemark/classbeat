import type { CSSProperties, ReactNode } from 'react'

/**
 * A box for a page title that takes a smaller size on a phone before it wraps to a second line
 * (styles/classes.css). The `h1` inside carries `title-fit`.
 */
export function FitTitle({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="title-box" style={{ '--cb-title-chars': title.length } as CSSProperties}>
      {children}
    </div>
  )
}
