import { useRef, type ReactNode } from 'react'
import { usePublishHeight } from '../../hooks/usePublishHeight'
import { useTakeBottom } from '../shell/bottomBar'

/**
 * The composer class page's one bottom bar (ADR 0043 section 3): the class's next step and the message
 * box. Below 1024 px it is fixed at the very bottom, clear of the safe area, in the tab bar's place; its
 * height goes to `--cb-classbar-h`, which the page, the cookie notice and the toasts keep free
 * (class-bar.css). From 1024 px it is the foot of the chat, without the step (the title line has it).
 */
export function ClassBar({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  usePublishHeight(ref, '--cb-classbar-h')
  useTakeBottom()
  return (
    <div ref={ref} data-class-bar="" data-testid="class-bar" className="class-bar flex min-w-0 flex-col gap-2 bg-surface">
      {children}
    </div>
  )
}
