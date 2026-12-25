import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react'

const ICONS = { info: Info, success: CircleCheck, warning: TriangleAlert, error: CircleAlert } as const

export type NoticeKind = keyof typeof ICONS

/**
 * The icon of a `.notice` (ADR 0043 section 2: a status is told by its words, an icon and its edge).
 * Every element with that class has one; `forms.css` places it and weighs the edge by `data-kind`.
 */
export function NoticeIcon({ kind }: { kind: NoticeKind }) {
  const Icon = ICONS[kind]
  return <Icon aria-hidden="true" size={18} strokeWidth={2.25} className="notice__icon" />
}
