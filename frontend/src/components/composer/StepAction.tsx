import { useId, useRef, type Ref } from 'react'
import type { CatalogueKey } from '../../i18n/en'
import { useT } from '../../i18n/I18n'
import { useFocusAnswer } from '../../hooks/composer/useFocusAnswer'
import type { ClassStep, StepAsk } from '../../lib/composer/classStep_policy'
import { Link } from '../../router/Router'
import { Notice } from '../forms'
import { NoticeIcon } from '../NoticeIcon'
import { Button } from '../ui/button'
import { StepWaitNotice, type WaysOn } from './StepWaitNotice'

const PLACE = 'flex min-w-0 flex-col gap-2 sm:max-lg:max-w-[45%] sm:max-lg:shrink-0 lg:max-w-72'

/** Why the class waits, in one line, and the button that goes on (ADR 0043 section 6). */
const ASKS: Record<StepAsk, { said: CatalogueKey; label: CatalogueKey }> = {
  mowl: { said: 'connect.mowl.songs', label: 'mowl.connectButton' },
  mowlForDesign: { said: 'connect.mowl.designShort', label: 'mowl.connectButton' },
  spotify: { said: 'connect.spotify.songs', label: 'music.connectSpotify' },
  find: { said: 'connect.mowl.press', label: 'connect.mowl.find' },
  design: { said: 'mowl.connected', label: 'interp.confirm.design' },
  mowlAgain: { said: 'connect.mowl.again', label: 'mowl.connectAgainButton' },
  spotifyForDesign: { said: 'connect.spotify.design', label: 'music.connectSpotify' },
  designReady: { said: 'connect.mowl.press', label: 'interp.confirm.design' },
}

/**
 * Beside an approval, a save or the press that finds songs: the message box holds a wish that was not sent. It comes up where the
 * instructor's finger may still be, so it is words only: a tap on it does nothing.
 */
export function UnsentWish({ kept = false }: { /** It is a stored message that is not sent now (#1683), not the box's text. */ kept?: boolean }) {
  const t = useT()
  return (
    <p role="alert" data-screen-only="" className="notice notice--flush text-sm" data-kind="warning" data-testid="unsent-wish">
      <NoticeIcon kind="warning" />
      {t(kept ? 'cw.chat.pendingHeld' : 'part.wish.unsent')}
    </p>
  )
}

/**
 * The class's next step (ADR 0043 section 3): one primary button, in the bottom bar or in the title
 * line. It writes nothing: Approve and save opens the approval sheet, Save and Update open their
 * confirmation. When it cannot be pressed it says why, with the ways on (`StepWaitNotice`).
 */
export function StepAction({
  step,
  again,
  onPress,
  ways,
  error,
  unsent = false,
  buttonRef,
  answer = 0,
}: {
  step: ClassStep
  /** The last update was undecided and then settled: "Update again". */
  again: boolean
  onPress: () => void
  ways: WaysOn
  /** An approval that failed after its sheet was closed. */
  error: string | null
  /** A wish stands in the message box: this step (the search for songs, too) would leave it out. */
  unsent?: boolean | 'kept'
  buttonRef: Ref<HTMLButtonElement>
  /** How many times MOWL was connected from this button (`useFocusAnswer`). */
  answer?: number
}) {
  const t = useT()
  const why = useId()
  const section = useRef<HTMLElement>(null)
  const ask = step.kind === 'ask' ? step.ask : null
  useFocusAnswer(section, ask, answer)
  if (step.kind === 'none') return null
  if (step.kind === 'ask') {
    const { said, label } = ASKS[step.ask]
    const spotify = step.ask === 'spotify' || step.ask === 'spotifyForDesign'
    const dialog = step.ask === 'mowl' || step.ask === 'mowlForDesign' || step.ask === 'mowlAgain'
    return (
      <section ref={section} aria-label={t('cw.step.region')} data-screen-only="" data-testid="class-step" data-ask={step.ask} className={PLACE}>
        <div className="flex min-w-0 flex-col gap-2" data-testid={spotify ? 'music-connect' : undefined}>
          <p id={why} role="status" className="m-0 text-sm text-muted">
            {t(said)}
          </p>
          {unsent !== false && step.ask === 'find' ? <UnsentWish kept={unsent === 'kept'} /> : null}
          {spotify ? (
            <Button asChild aria-describedby={why}>
              <Link to="/account/spotify">{t(label)}</Link>
            </Button>
          ) : (
            // A new meaning is a new button: a press meant for the old one never does the new thing.
            <Button key={step.ask} ref={buttonRef} aria-describedby={why} aria-haspopup={dialog ? 'dialog' : undefined} onClick={onPress}>
              {t(label)}
            </Button>
          )}
        </div>
      </section>
    )
  }
  const label =
    step.kind === 'approve'
      ? t('cw.approve.button')
      : step.kind === 'save'
        ? t('class.save.title')
        : t(again ? 'class.save.updateAgain' : 'class.save.update')
  return (
    <section
      aria-label={t('cw.step.region')}
      data-testid="class-step"
      className={PLACE}
    >
      {error !== null ? <Notice kind="error">{error}</Notice> : null}
      <StepWaitNotice id={why} step={step} ways={ways} />
      {unsent !== false && step.wait === null ? <UnsentWish kept={unsent === 'kept'} /> : null}
      <Button
        ref={buttonRef}
        disabled={step.wait !== null}
        aria-describedby={step.wait !== null ? why : undefined}
        aria-haspopup={step.kind === 'approve' ? 'dialog' : undefined}
        onClick={onPress}
      >
        {label}
      </Button>
    </section>
  )
}
