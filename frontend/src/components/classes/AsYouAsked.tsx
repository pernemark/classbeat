import type { InterpretationItem } from '../../api/interpretationItems'
import { useT } from '../../i18n/I18n'
import { interpretationNote } from '../../lib/interpretationNote'

/** "Length: 60 minutes" as a label and a value; a line with no label is all value. */
function split(text: string): { label: string | null; value: string } {
  const at = text.indexOf(': ')
  return at < 0 ? { label: null, value: text } : { label: text.slice(0, at), value: text.slice(at + 2) }
}

/**
 * The planning stage's summary card (owner, 2026-11-28): what the instructor asked for, as tiles, and
 * what classbeat decides. Every word comes from the reading's own catalogue lines.
 */
export function AsYouAsked({ items }: { items: readonly InterpretationItem[] }) {
  const t = useT()
  const note = interpretationNote(items)
  if (note.asked.length === 0 && note.shapeNotes.length === 0) return null
  return (
    <section aria-labelledby="as-asked-title" className="flex flex-col gap-4" data-testid="as-you-asked">
      {note.asked.length > 0 ? (
        <>
          <h2 id="as-asked-title" className="m-0 text-xs font-semibold uppercase tracking-wider text-muted">
            {t('interp.asked')}
          </h2>
          <ul className="m-0 grid list-none grid-cols-2 gap-2.5 p-0">
            {note.asked.map((line) => {
              const { label, value } = split(line.text)
              return (
                <li key={line.id} className="flex min-w-0 flex-col rounded-xl bg-raised px-3.5 py-3">
                  {label !== null ? <span className="text-[0.8125rem] text-muted">{label}</span> : null}
                  <span className="break-words text-[1.0625rem] font-bold">{value}</span>
                </li>
              )
            })}
          </ul>
        </>
      ) : null}
      {note.shapeNotes.length > 0 ? (
        <>
          <h2 className="m-0 text-xs font-semibold uppercase tracking-wider text-muted">{t('plan.decides')}</h2>
          <ul className="m-0 flex flex-col gap-1 pl-5 text-[0.9375rem] text-muted">
            {note.shapeNotes.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  )
}
