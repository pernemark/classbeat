import { useId, type Ref } from 'react'
import type { CatalogueKey } from '../../i18n/en'
import { useT } from '../../i18n/I18n'
import type { ClassStep, Reread, StepWait } from '../../lib/composer/classStep_policy'
import type { ReadFailure } from '../../lib/readState'
import { Notice } from '../forms'
import { ReadFailed } from '../ReadFailed'
import { Button } from '../ui/button'

const WAITS: Record<StepWait, CatalogueKey> = {
  paused: 'cw.step.paused',
  checkFailed: 'cw.approve.checkFailed',
  checking: 'cw.approve.checking',
  message: 'cw.approve.hold',
  replaced: 'cw.step.replaced',
  approving: 'cw.step.approving',
  accepted: 'cw.step.accepted',
  running: 'class.waitRunning',
  noProgram: 'class.save.updateUnavailable',
}

/** Why the step has to wait, in one sentence. */
export function StepWaitText({ wait, id }: { wait: StepWait; id?: string }) {
  const t = useT()
  return (
    <p id={id} className="m-0 text-sm text-muted" data-testid="step-wait" data-wait={wait}>
      {t(WAITS[wait])}
    </p>
  )
}

/** Beside an approval or a save: the message box holds a wish that was not sent. */
export function UnsentWish() {
  const t = useT()
  return (
    <p className="m-0 text-sm font-semibold" data-testid="unsent-wish">
      {t('part.wish.unsent')}
    </p>
  )
}

/**
 * The class's next step (ADR 0043 section 3): one primary button, in the bottom bar or in the title
 * line. It writes nothing: Approve and save opens the approval sheet, Save and Update open their
 * confirmation. When it cannot be pressed it says why, and offers the check again when that failed.
 */
export function StepAction({
  step,
  again,
  onPress,
  onRetryCheck,
  reread,
  read,
  error,
  unsent = false,
  buttonRef,
}: {
  step: ClassStep
  /** The last update was undecided and then settled: "Update again". */
  again: boolean
  onPress: () => void
  onRetryCheck: () => void
  /** The step waits for the class to be read again, and that brought nothing (`rereadOf`). */
  reread: Reread
  read: { failure: ReadFailure | null; reading: boolean; retry: () => void }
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
      {step.wait !== null && reread === 'failed' && read.failure !== null ? (
        <div id={why}>
          <ReadFailed failure={read.failure} reading={read.reading} onRetry={read.retry} stale />
        </div>
      ) : step.wait !== null ? (
        <div className="flex flex-wrap items-center gap-2">
          <StepWaitText id={why} wait={step.wait} />
          {step.wait === 'checkFailed' ? (
            <Button variant="secondary" className="px-3 text-[0.8125rem]" onClick={onRetryCheck}>
              {t('cw.approve.checkRetry')}
            </Button>
          ) : null}
          {reread === 'offer' ? (
            <Button variant="secondary" className="px-3 text-[0.8125rem]" onClick={read.retry}>
              {t('cw.step.reread')}
            </Button>
          ) : null}
        </div>
      ) : null}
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
