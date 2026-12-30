import type { Handoff } from '../../hooks/useHandoff'
import { ApiError } from '../../api/client'
import { designFromInterpretation, interpretAgain } from '../../api/interpret'
import { useT } from '../../i18n/I18n'
import { recallRequest, rememberRequest, startAgainPath } from '../../lib/startRequest'
import { Link, useRouter } from '../../router/Router'
import { useWrite } from '../../hooks/useWrite'
import { Notice } from '../forms'
import { ConnectMowl } from '../connect/ConnectMowl'
import { UnknownNotice } from '../UnknownNotice'
import { Button } from '../ui/button'
import { refusalCopy, type RefusalAction } from '../../lib/handoffRefusal'
import { PlanChoice } from '../plans/PlanChoice'

/**
 * What the hand-off of a free-text class says in the class panel (MA3; the hand-off itself is
 * `useHandoff`): reading the request, starting the design, or why it stopped. A stored
 * `not_connected` refusal offers "Interpret again" (no credit: it reads the same request again in a
 * new class with the connections as they are now). Every other stored reason has its own line and
 * actions (`lib/handoffRefusal`); a failure offers the start screen with the same request.
 */
export function HandoffStatus({ classId, handoff }: { classId: string; handoff: Handoff }) {
  const t = useT()
  const { navigate } = useRouter()
  // Both get the same job back when they are sent twice (`classes/interpret_again.py`, `classes/interpretation.py`).
  const again = useWrite({ repeat: true })
  const retrying = useWrite({ repeat: true })
  const { phase, refusal, retry } = handoff
  const sad = phase === 'refused' || phase === 'failed' || phase === 'error'
  if (phase === 'idle' || phase === 'confirm') return null // the reading's own questions ask for the confirmation
  if (phase === 'choose' && handoff.held !== null) return <PlanChoice need={handoff.held} onWithin={handoff.designWithinPlan} />
  if (!sad) {
    return (
      <p className="m-0 text-muted" role="status">
        {phase === 'reading' ? t('start.handoff.waiting') : t('start.handoff.starting')}
      </p>
    )
  }
  const interpretAgainNow = () => {
    void again.send((listener) => interpretAgain(classId, listener), {
      done: (made) => {
        const kept = recallRequest(classId)
        if (kept !== null) rememberRequest(made.classId, kept)
        navigate(`/classes/${made.classId}`)
      },
    })
  }
  const retryRefusedNow = () => {
    // The stored refusal is answered as it is until a retry clears it (ADR 0038 amendment 2026-11-24):
    // ask the server once more, then read the hand-off again, whichever way it answered (or did not).
    void retrying.send(
      async (listener) => {
        try {
          await designFromInterpretation(classId, handoff.interpretJobId, true, listener)
        } catch (error) {
          // Whatever the server answered (409 "already designed", 429 busy ...), the stored refusal
          // may have changed: read the hand-off again. Anything that is not an API answer is a real error.
          if (!(error instanceof ApiError)) throw error
        }
      },
      { done: retry, unknown: retry },
    )
  }
  if (phase === 'refused' && refusal === 'needs_mowl') {
    // The class waits: once MOWL is there, only this button goes on, with the reading that was confirmed.
    return (
      <div className="flex flex-col gap-3" data-testid="handoff-stopped" data-kind="account">
        <ConnectMowl
          why="connect.mowl.design"
          done={
            <Button disabled={retrying.busy} onClick={retryRefusedNow}>
              {t('interp.confirm.design')}
            </Button>
          }
        />
        {retrying.unknown ? <UnknownNotice>{[t('unknown.start', { button: t('interp.confirm.design') })]}</UnknownNotice> : null}
        {retrying.error ? <Notice kind="error">{retrying.error}</Notice> : null}
      </div>
    )
  }
  const copy = phase === 'refused' ? refusalCopy(refusal) : null
  const message = copy !== null ? t(copy.text) : t(phase === 'failed' ? 'start.handoff.failed' : 'start.handoff.error')
  const actions: readonly RefusalAction[] = copy !== null ? copy.actions : phase === 'error' ? ['retry', 'startAgain'] : ['startAgain']
  const act = {
    interpretAgain: (
      <Button key="interpretAgain" disabled={again.busy} onClick={interpretAgainNow}>
        {t('ws.interpretAgain')}
      </Button>
    ),
    // After an error the hand-off itself is read again; after a refusal the server is asked again.
    retry: (
      <Button key="retry" disabled={retrying.busy} onClick={phase === 'refused' ? retryRefusedNow : retry}>
        {t('ws.tryAgainNow')}
      </Button>
    ),
    account: <Link key="account" to="/account">{t('class.goToAccount')}</Link>,
    spotify: <Link key="spotify" to="/account/spotify">{t('music.connectSpotify')}</Link>,
    startAgain: <Link key="startAgain" to={startAgainPath(classId)}>{t('start.handoff.tryAgain')}</Link>,
    changeRequest: <Link key="changeRequest" to={startAgainPath(classId)}>{t('start.handoff.changeRequest')}</Link>,
    connectMowl: null, // asked in place, above
    classes: <Link key="classes" to="/classes">{t('class.list.title')}</Link>,
  }
  return (
    <div className="flex flex-col gap-3" data-testid="handoff-stopped" data-kind={copy?.kind ?? 'other'}>
      {phase === 'error' && handoff.unanswered === true ? (
        <UnknownNotice>{[t('start.handoff.unanswered', { button: t('ws.tryAgainNow') })]}</UnknownNotice>
      ) : (
        <Notice kind="error">{message}</Notice>
      )}
      {again.unknown || retrying.unknown ? (
        <UnknownNotice>{[t('unknown.start', { button: t(again.unknown ? 'ws.interpretAgain' : 'ws.tryAgainNow') })]}</UnknownNotice>
      ) : null}
      {again.error ? <Notice kind="error">{again.error}</Notice> : null}
      {retrying.error ? <Notice kind="error">{retrying.error}</Notice> : null}
      {actions.length > 0 ? <p className="m-0 flex flex-wrap items-center gap-3">{actions.map((a) => act[a])}</p> : null}
    </div>
  )
}
