import { useId, type Ref } from 'react'
import { useT } from '../../i18n/I18n'
import type { ClassStep } from '../../lib/composer/classStep_policy'
import { Notice } from '../forms'
import { NoticeIcon } from '../NoticeIcon'
import { Button } from '../ui/button'
import { StepWaitNotice, type WaysOn } from './StepWaitNotice'

/**
 * Beside an approval or a save: the message box holds a wish that was not sent. It comes up where the
 * instructor's finger may still be, so it is words only: a tap on it does nothing.
 */
export function UnsentWish() {
  const t = useT()
  return (
    <p role="alert" data-screen-only="" className="notice notice--flush text-sm" data-kind="warning" data-testid="unsent-wish">
      <NoticeIcon kind="warning" />
      {t('part.wish.unsent')}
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
}: {
  step: ClassStep
  /** The last update was undecided and then settled: "Update again". */
  again: boolean
  onPress: () => void
  ways: WaysOn
  /** An approval that failed after its sheet was closed. */
  error: string | null
  /** A wish stands in the message box: this step would leave it out. */
  unsent?: boolean
  buttonRef: Ref<HTMLButtonElement>
}) {
  const t = useT()
  const why = useId()
  if (step.kind === 'none') return null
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
      className="flex min-w-0 flex-col gap-2 sm:max-lg:max-w-[45%] sm:max-lg:shrink-0 lg:max-w-72"
    >
      {error !== null ? <Notice kind="error">{error}</Notice> : null}
      <StepWaitNotice id={why} step={step} ways={ways} />
      {unsent && step.wait === null ? <UnsentWish /> : null}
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
