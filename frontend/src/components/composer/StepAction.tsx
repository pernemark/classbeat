import { useEffect, useId, useRef, type Ref } from 'react'
import type { CatalogueKey } from '../../i18n/en'
import { useT } from '../../i18n/I18n'
import type { ClassStep, StepAsk } from '../../lib/composer/classStep_policy'
import { Link } from '../../router/Router'
import { Notice } from '../forms'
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
  buttonRef,
  moved = false,
}: {
  step: ClassStep
  /** The last update was undecided and then settled: "Update again". */
  again: boolean
  onPress: () => void
  ways: WaysOn
  /** An approval that failed after its sheet was closed. */
  error: string | null
  buttonRef: Ref<HTMLButtonElement>
  /** MOWL was connected from this button on this visit. */
  moved?: boolean
}) {
  const t = useT()
  const why = useId()
  const section = useRef<HTMLElement>(null)
  const ask = step.kind === 'ask' ? step.ask : null
  // MOWL was connected from this very button, and it has become something else: the focus follows.
  useEffect(() => {
    if (moved && ask !== null && ask !== 'mowl' && ask !== 'mowlForDesign') section.current?.querySelector<HTMLElement>('a, button')?.focus()
  }, [moved, ask])
  if (step.kind === 'none') return null
  if (step.kind === 'ask') {
    const { said, label } = ASKS[step.ask]
    return (
      <section ref={section} aria-label={t('cw.step.region')} data-testid="class-step" data-ask={step.ask} className={PLACE}>
        <div className="flex min-w-0 flex-col gap-2" data-testid={step.ask === 'spotify' ? 'music-connect' : undefined}>
          <p id={why} role="status" className="m-0 text-sm text-muted">
            {t(said)}
          </p>
          {step.ask === 'spotify' ? (
            <Button asChild aria-describedby={why}>
              <Link to="/account/spotify">{t(label)}</Link>
            </Button>
          ) : (
            <Button ref={buttonRef} aria-describedby={why} aria-haspopup={step.ask === 'mowl' || step.ask === 'mowlForDesign' ? 'dialog' : undefined} onClick={onPress}>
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
