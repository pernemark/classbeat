import { useRef } from 'react'
import { useT } from '../../i18n/I18n'
import type { PartEdits } from '../../hooks/ride/usePartEdits'
import type { Press } from '../../lib/ride/partEdit_policy'
import { didText, offText, pressName } from '../../lib/ride/partWords'
import type { Act } from '../../lib/ride/pressQueue_model'
import { Notice } from '../forms'
import { UnknownNotice } from '../UnknownNotice'
import { Button } from '../ui/button'
import { useClearOfBar } from './useClearOfBar'

/**
 * What the last press under the ride came to: what it did with one Undo, or why it was not made and what
 * else can be done. It stands under the controls, so it never covers them, is scrolled clear
 * of the bar at the bottom when it is under it, and stays until the next press.
 */
export function PartOutcome(props: Parameters<typeof Said>[0]) {
  const box = useRef<HTMLDivElement>(null)
  const { waiting, outcome } = props.edits
  useClearOfBar(box, waiting || outcome === null ? null : outcome.kind)
  return (
    <div ref={box} className="empty:hidden">
      <Said {...props} />
    </div>
  )
}

function Said({
  edits,
  names,
  behind,
  onAsk,
}: {
  edits: PartEdits
  names: readonly string[]
  /** MOWL has an earlier version of this class. */
  behind: boolean
  /** Writes the change in the chat's box; null where the chat cannot take it. */
  onAsk: ((press: Press) => void) | null
}) {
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
  if (edits.waiting || outcome === null) {
    // The same place says that something is on its way, so that the page under it does not jump.
    return (
      <div role="status" className="empty:hidden" data-testid="part-outcome">
        {edits.waiting ? <p className="m-0 flex min-h-11 items-center text-[0.9375rem] text-muted">{t('part.wait')}</p> : null}
      </div>
    )
  }
  if (outcome.kind === 'done') {
    const { act, before, after } = outcome
    return (
      <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="part-outcome">
        <p className="m-0 min-w-0 flex-1 basis-56 text-[0.9375rem]">
          {act.kind === 'undo' ? t('part.did.undone') : didText(act, before, after, names)}
          {behind ? ` ${t('part.mowl')}` : ''}
        </p>
        {act.kind === 'undo' ? null : (
          <Button variant="secondary" onClick={edits.undo}>
            {t('part.undo')}
          </Button>
        )}
      </div>
    )
  }
  const what = nameOf(outcome.act)
  if (outcome.kind === 'looking' || outcome.kind === 'notThere') {
    const look = (
      <Button variant="secondary" onClick={edits.look}>
        {t('part.unknown.check')}
      </Button>
    )
    return (
      <div data-testid="part-outcome">
        <UnknownNotice checking={outcome.kind === 'looking'} actions={look}>
          {outcome.kind === 'looking' ? [t('part.unknown.looking', { what })] : [t('part.unknown.not', { what }), t('part.unknown.again')]}
        </UnknownNotice>
      </div>
    )
  }
  const text =
    outcome.kind === 'stale'
      ? t('part.stale', { what })
      : t('part.refused', {
          what,
          why: outcome.kind === 'refused' ? outcome.why : offText(outcome.act.kind, outcome.off, names[outcome.act.part + 1] ?? ''),
        })
  return (
    <div className="flex flex-col items-start gap-2" data-testid="part-outcome" data-outcome={outcome.kind}>
      <Notice kind="error">
        {text}
        {outcome.dropped > 0 ? ` ${t('part.dropped', { count: outcome.dropped })}` : ''}
      </Notice>
      {outcome.kind === 'stale' ? (
        outcome.again ? (
          <Button variant="secondary" onClick={edits.again}>
            {t('part.stale.again')}
          </Button>
        ) : null
      ) : outcome.kind === 'off' || outcome.offer ? (
        ask(outcome.act)
      ) : null}
    </div>
  )
}
