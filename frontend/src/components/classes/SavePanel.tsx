import { useEffect, useRef, type ReactNode } from 'react'
import { useT } from '../../i18n/I18n'
import { Notice } from '../forms'
import { StartNotice } from '../StartNotice'
import { UpgradeLink } from '../plans/UpgradeLink'
import { Button } from '../ui/button'
import { ConfirmButtons, Outcome, WriteRun } from './SaveProgress'
import type { SaveFlow } from './useSaveFlow'
import { NoticeIcon } from '../NoticeIcon'

/**
 * Save to MOWL and Update saved, drawn in the class header (ADR 0028 section 2: the primary action
 * is not buried). The state is `useSaveFlow`; this file is the three places it shows: the buttons
 * (`SaveActions`), the line that says what MOWL holds (`SaveStatus`) and the notices under the
 * header (`SaveNotices`: the confirmation, the progress and the outcome). The writes are asked first.
 */
export function SaveActions({ flow }: { flow: SaveFlow }) {
  const t = useT()
  if (flow.mode !== null) return null
  return (
    <div
      data-action-bar=""
      role="group"
      aria-label={t('ws.saveBar')}
      // On a phone the same buttons are a bar at the foot of the screen, so Save is in reach on both tabs.
      data-bottom-bar=""
      className="flex flex-wrap items-center gap-2 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-[calc(6rem+var(--cb-notice-h))] max-lg:z-30 max-lg:justify-center max-lg:border-t max-lg:border-line max-lg:bg-surface max-lg:p-3 lg:order-last"
    >
      <Button
        disabled={!flow.canWrite}
        onClick={() => {
          flow.setMode('save')
        }}
      >
        {flow.again === 'save'
          ? t('class.save.again')
          : flow.hasSaved
            ? t('class.save.asNew')
            : t('class.save.title')}
      </Button>
      {flow.showUpdate ? (
        <Button
          variant="secondary"
          disabled={!flow.canWrite || flow.savedId === null}
          onClick={() => {
            flow.setMode(flow.updateOverwrites ? 'overwrite' : 'update')
          }}
        >
          {flow.again === 'update' ? t('class.save.updateAgain') : t('class.save.update')}
        </Button>
      ) : null}
    </div>
  )
}

/** What MOWL holds for this class, one line under the title. */
export function SaveStatus({ flow }: { flow: SaveFlow }) {
  return (
    <p data-testid="saved-state" className="m-0 text-[0.9375rem] text-muted">
      {flow.stateLine}
    </p>
  )
}

export function SaveNotices({
  flow,
  before = null,
  said = null,
}: {
  flow: SaveFlow
  /** Read before the confirmation's own text, inside it (the composer page's Not as asked items). */
  before?: ReactNode
  /** What the button that starts a save says already: it is not said twice. */
  said?: string | null
}) {
  const t = useT()
  const { mode, action, summary, number } = flow
  const confirmRef = useRef<HTMLDivElement>(null)
  // The confirmation takes focus when it opens, so a keyboard user lands on its buttons.
  useEffect(() => {
    if (mode !== null) confirmRef.current?.focus()
  }, [mode])
  const close = () => {
    flow.setMode(null)
  }
  return (
    <>
      {flow.hasSaved && flow.detached ? <p className="muted m-0">{t('class.save.detachedOther')}</p> : null}
      {/* While the first version is being made the job's own panel says so (#1665): no lines here. */}
      {flow.current === null && !flow.busy ? <p className="muted m-0">{t('class.save.noVersion')}</p> : null}
      {flow.decision ? <Notice kind="info">{flow.decision}</Notice> : null}
      {flow.finished ? (
        <Outcome
          done={flow.finished}
          soundless={summary.soundless}
          onUpdateAnyway={() => {
            flow.setMode('overwrite')
          }}
        />
      ) : null}
      {/* Once a run or its end shows, that says what became of the press. */}
      {flow.run === null && flow.finished === null ? <StartNotice start={action} classId={summary.id} /> : null}
      {action.upgrade ? <UpgradeLink /> : null}
      {flow.lost ? <Notice>{t('class.save.lost')}</Notice> : null}
      {flow.run ? (
        <WriteRun
          key={flow.run.id}
          jobId={flow.run.id}
          kind={flow.run.kind}
          onLost={flow.onRunLost}
          onFinished={flow.onRunFinished}
        />
      ) : null}
      {flow.busy && !flow.writing && flow.current !== null && said !== 'running' ? <p className="muted m-0">{t('class.waitRunning')}</p> : null}
      {/* A job that shows after a press with no answer is most likely its own: nothing to confirm meanwhile. */}
      {mode !== null && !(action.unknown && flow.run !== null) ? (
        <div className="notice" data-kind="warning" role="group" aria-label={t('class.confirm')} tabIndex={-1} ref={confirmRef}>
          <NoticeIcon kind="warning" />
          {before}
          {mode === 'save' ? (
            <>
              <p>
                {t(summary.soundless ? 'class.save.confirmSaveSoundless' : 'class.save.confirmSave', {
                  number: String(number ?? '?'),
                })}
                {flow.hasSaved ? ` ${t('class.save.confirmSaveMore')}` : ''}
              </p>
              <ConfirmButtons
                label={t('class.save.title')}
                busy={action.busy}
                onConfirm={() => {
                  flow.start('save', false)
                }}
                onCancel={close}
              />
            </>
          ) : null}
          {mode === 'update' ? (
            <>
              <p>
                {t(summary.soundless ? 'class.save.confirmUpdateSoundless' : 'class.save.confirmUpdate', {
                  number: String(number ?? '?'),
                })}
              </p>
              <ConfirmButtons
                label={t('class.save.updateButton')}
                busy={action.busy}
                onConfirm={() => {
                  flow.start('update', false)
                }}
                onCancel={close}
              />
            </>
          ) : null}
          {mode === 'overwrite' ? (
            <>
              <p>
                <strong>{t('class.save.overwriteTitle')}</strong>{' '}
                {t('class.save.overwriteText', { number: String(number ?? '?') })}
              </p>
              <ConfirmButtons
                danger
                label={t('class.save.replace')}
                busy={action.busy}
                onConfirm={() => {
                  flow.start('update', true)
                }}
                onCancel={close}
              />
            </>
          ) : null}
        </div>
      ) : null}
      {flow.hasSaved && !flow.upToDate && flow.savedId === null && said !== 'noProgram' ? (
        <p className="muted m-0" data-testid="update-unavailable">
          {t('class.save.updateUnavailable')}
        </p>
      ) : null}
    </>
  )
}
