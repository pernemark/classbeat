import { useLayoutEffect, useRef } from 'react'
import { useT } from '../../i18n/I18n'
import type { PartEdits } from '../../hooks/ride/usePartEdits'
import type { Press } from '../../lib/ride/partEdit_policy'
import { didText, offText, pressId, pressName } from '../../lib/ride/partWords'
import type { Act } from '../../lib/ride/pressQueue_model'
import { Notice } from '../forms'
import { UnknownNotice } from '../UnknownNotice'
import { Button } from '../ui/button'
import { useClearOfBar } from './useClearOfBar'

const UNREAD = { answered: 'part.unread.made', lost: 'part.unread.lost', stale: 'part.unread.stale' } as const

interface Props {
  edits: PartEdits
  names: readonly string[]
  /** MOWL has an earlier version of this class. */
  behind: boolean
  /** Writes the change in the chat's box; null where the chat cannot take it. */
  onAsk: ((press: Press) => void) | null
}

/**
 * What the last press under the ride came to: what it did with one Undo, or why it was not made and what
 * else can be done. It stands under the controls, so it never covers them, is scrolled clear of the bar at
 * the bottom when it is under it, and stays until the next press. When a button here goes away with the
 * keyboard on it, the control of the press it was about takes the focus.
 */
export function PartOutcome(props: Props) {
  const box = useRef<HTMLDivElement>(null)
  /** The control to go to once a button that was pressed here is gone; empty: the first one. */
  const used = useRef<string | null>(null)
  const { waiting, outcome } = props.edits
  useClearOfBar(box, waiting || outcome === null ? null : outcome.kind)
  useLayoutEffect(() => {
    if (used.current === null) return
    const held = document.activeElement
    if (held !== null && held !== document.body) {
      if (box.current?.contains(held) !== true) used.current = null // the user went on
      return
    }
    const controls = box.current?.closest('[data-testid="part-controls"]')
    const own = used.current === '' ? null : controls?.querySelector<HTMLElement>(`[data-press="${used.current}"]`)
    ;(own ?? controls?.querySelector<HTMLElement>('[data-press]'))?.focus({ preventScroll: true })
    used.current = null
  })
  return (
    <div
      ref={box}
      className="empty:hidden"
      onClickCapture={(event) => {
        if (!(event.target instanceof Element) || event.target.closest('button') === null) return
        used.current = outcome === null || outcome.act.kind === 'undo' ? '' : pressId(outcome.act)
      }}
    >
      <Said {...props} />
    </div>
  )
}

function Said({ edits, names, behind, onAsk }: Props) {
  const t = useT()
  const { outcome } = edits
  const nameOf = (act: Act) => (act.kind === 'undo' ? t('part.what.undo') : pressName(act, names[act.part] ?? ''))
  const ask = (act: Act) =>
    onAsk === null || act.kind === 'undo' ? null : (
      <Button
        variant="secondary"
        onClick={() => {
          onAsk(act)
        }}
      >
        {t('part.ask')}
      </Button>
    )
  if (edits.waiting || outcome === null || outcome.kind === 'done') {
    // One status for all of it, so that each is read out, and the page under it does not jump when the message
    // comes. What is in it is made anew each time: a line that is reused moves from one layout to the next.
    const done = edits.waiting || outcome?.kind !== 'done' ? null : outcome
    return (
      <div role="status" className="empty:hidden" data-testid="part-outcome">
        {edits.waiting ? (
          <p key="storing" className="m-0 flex min-h-11 items-center text-[0.9375rem] text-muted">
            {t(edits.full ? 'part.wait.full' : 'part.wait')}
          </p>
        ) : done === null ? null : (
          <div key="done" className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="m-0 min-w-0 flex-1 basis-56 text-[0.9375rem]">
              {done.act.kind === 'undo' ? t('part.did.undone') : didText(done.act, done.before, done.after, names)}
              {behind ? ` ${t('part.mowl')}` : ''}
            </p>
            {done.act.kind === 'undo' ? null : (
              <Button variant="secondary" onClick={edits.undo}>
                {t('part.undo')}
              </Button>
            )}
          </div>
        )}
      </div>
    )
  }
  const what = nameOf(outcome.act)
  const dropped = outcome.dropped > 0 ? [t('part.dropped', { count: outcome.dropped })] : []
  if (outcome.kind === 'looking' || outcome.kind === 'notThere' || outcome.kind === 'unread') {
    const lines =
      outcome.kind === 'looking'
        ? [t('part.unknown.looking', { what })]
        : outcome.kind === 'notThere'
          ? [t('part.unknown.not', { what }), t('part.unknown.again')]
          : [t(UNREAD[outcome.how], { what })]
    return (
      <div data-testid="part-outcome" data-outcome={outcome.kind}>
        <UnknownNotice
          checking={outcome.kind === 'looking'}
          actions={
            <Button variant="secondary" onClick={edits.look}>
              {t('part.unknown.check')}
            </Button>
          }
        >
          {[...lines, ...dropped]}
        </UnknownNotice>
      </div>
    )
  }
  const text =
    outcome.kind === 'stale'
      ? t('part.stale', { what })
      : outcome.kind === 'other'
        ? t(outcome.made ? 'part.other.made' : 'part.other.lost', { what })
        : t('part.refused', {
            what,
            why: outcome.kind === 'refused' ? outcome.why : offText(outcome.act.kind, outcome.off, names[outcome.act.part + 1] ?? ''),
          })
  return (
    <div className="flex flex-col items-start gap-2" data-testid="part-outcome" data-outcome={outcome.kind}>
      <Notice kind="error">
        {[text, ...dropped].join(' ')}
      </Notice>
      {outcome.kind === 'stale' ? (
        outcome.again ? (
          <Button variant="secondary" onClick={edits.again}>
            {t('part.stale.again')}
          </Button>
        ) : null
      ) : outcome.kind === 'off' || (outcome.kind === 'refused' && outcome.offer) ? (
        ask(outcome.act)
      ) : null}
    </div>
  )
}
