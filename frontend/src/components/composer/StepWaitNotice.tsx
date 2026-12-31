import { useRef } from 'react'
import type { CatalogueKey } from '../../i18n/en'
import { useT } from '../../i18n/I18n'
import { useFocusParentOnLeave } from '../../hooks/useFocusParentOnLeave'
import { wentThrough, type ClassStep, type Reread, type StepWait } from '../../lib/composer/classStep_policy'
import type { ReadFailure } from '../../lib/readState'
import { NoticeIcon } from '../NoticeIcon'
import { ReadFailed } from '../ReadFailed'
import { Button } from '../ui/button'

const WAITS: Record<StepWait, CatalogueKey> = {
  paused: 'cw.step.paused',
  sending: 'cw.step.sending',
  unsure: 'cw.step.unsure',
  checkFailed: 'cw.approve.checkFailed',
  checking: 'cw.approve.checking',
  message: 'cw.approve.hold',
  notFound: 'cw.step.notFound',
  swapping: 'cw.step.replaced',
  replaced: 'cw.step.replaced',
  approving: 'cw.step.approving',
  accepted: 'cw.step.accepted',
  rereading: 'cw.step.rereading',
  running: 'class.waitRunning',
  noProgram: 'class.save.updateUnavailable',
}

/** The waits that went wrong and ask for something: these are warnings; the others only take time. */
const PROBLEMS: ReadonlySet<StepWait> = new Set(['checkFailed', 'unsure', 'notFound'])

/** The ways on from a wait. */
export interface WaysOn {
  /** The step waits for the class to be read again, and that brought nothing (`rereadOf`). */
  reread: Reread
  read: { failure: ReadFailure | null; reading: boolean; retry: () => void }
  /** Reads the stored messages again (or `composer_flow`, when that is what is not known). */
  onCheck: () => void
  /** The two choices about a message that was not found: neither is made for the instructor. */
  onSendAgain: () => void
  onWithoutMessage: () => void
}

/** Why the step has to wait, in one sentence, with the ways on: the same in the bar, the title line and the open sheet. */
export function StepWaitNotice({ step, ways, id, live = false }: { step: ClassStep; ways: WaysOn; id?: string; /** Announced when it changes. */ live?: boolean }) {
  const t = useT()
  if (step.kind === 'none' || step.wait === null) return null
  if (ways.reread === 'failed' && ways.read.failure !== null) {
    return (
      <ReadFailed
        id={id}
        failure={ways.read.failure}
        reading={ways.read.reading}
        onRetry={ways.read.retry}
        message={t('class.page.newestFailed')}
        stale={wentThrough(step)}
      />
    )
  }
  const actions: [CatalogueKey, () => void][] =
    step.wait === 'checkFailed'
      ? [['cw.approve.checkRetry', ways.onCheck]]
      : step.wait === 'unsure'
        ? [['cw.step.check', ways.onCheck]]
        : step.wait === 'notFound'
          ? [['cw.step.sendAgain', ways.onSendAgain], ['cw.step.without', ways.onWithoutMessage]]
          : ways.reread === 'offer'
            ? [['cw.step.reread', ways.read.retry]]
            : []
  return <WaitRow key={step.wait} id={id} wait={step.wait} actions={actions} live={live} />
}

function WaitRow({ id, wait, actions, live }: { id: string | undefined; wait: StepWait; actions: [CatalogueKey, () => void][]; live: boolean }) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  useFocusParentOnLeave(box)
  const problem = PROBLEMS.has(wait)
  return (
    <div
      ref={box}
      className={problem ? 'notice notice--flush flex flex-wrap items-center gap-2' : 'flex flex-wrap items-center gap-2'}
      data-kind={problem ? 'warning' : undefined}
    >
      {problem ? <NoticeIcon kind="warning" /> : null}
      {/* A wait that went wrong is said wherever it stands: in the bar and the title line too, not only in the sheet. */}
      <p id={id} role={problem ? 'alert' : live ? 'status' : undefined} className={problem ? 'm-0 text-sm font-semibold' : 'm-0 text-sm text-muted'} data-testid="step-wait" data-wait={wait}>
        {t(WAITS[wait])}
      </p>
      {actions.map(([label, onClick]) => (
        <Button key={label} variant="secondary" className="px-3 text-[0.8125rem]" onClick={onClick}>
          {t(label)}
        </Button>
      ))}
    </div>
  )
}
