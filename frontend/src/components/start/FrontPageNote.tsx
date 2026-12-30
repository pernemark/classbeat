import type { RefObject } from 'react'
import { useT } from '../../i18n/I18n'
import { forgetWords } from '../../lib/waitingWords'
import type { Handed } from './handed'

/**
 * Says where words the instructor did not type here come from (#1663), while they stand as they came: on
 * a shared computer they can be the last visitor's, so one press takes them away.
 */
export function FrontPageNote({
  handed,
  words,
  box,
  onClear,
}: {
  handed: Handed | null
  words: string
  box: RefObject<HTMLTextAreaElement | null>
  onClear: () => void
}) {
  const t = useT()
  if (handed?.from !== 'words' || handed.text !== words) return null
  // The button is a full target; the air it brings above and below is taken back from the gaps, so that the ride
  // stays on a phone's first screen (ADR 0038 section 10.1).
  return (
    <p className="m-0 -mb-2 flex flex-wrap items-center gap-x-2 text-[0.875rem] text-muted" data-testid="front-page-note">
      {t('start.front.note')}
      <button
        type="button"
        data-screen-only=""
        onClick={() => {
          forgetWords()
          onClear()
          box.current?.focus()
        }}
        className="inline-flex min-h-11 max-sm:-mt-2 cursor-pointer items-center border-0 bg-transparent p-0 text-[0.875rem] font-semibold text-text underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        {t('start.front.clear')}
      </button>
    </p>
  )
}
