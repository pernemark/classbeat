import type { RefObject } from 'react'
import type { InterpretationItem } from '../../api/interpretationItems'
import type { RevisionState } from '../../hooks/useClassData'
import type { ApproveSheetFlow } from '../../hooks/composer/useApproveSheet'
import { useT } from '../../i18n/I18n'
import type { ClassStep } from '../../lib/composer/classStep_policy'
import { NotAskedOfVersion } from '../classes/NotAskedBefore'
import { Notice } from '../forms'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog'
import { UnsentWish } from './StepAction'
import { StepWaitNotice, type WaysOn } from './StepWaitNotice'

/**
 * What Approve and save writes, and the only button that approves (ADR 0043 section 3, ADR 0038
 * section 7). It approves what it was opened for (`useApproveSheet`): when that is no longer what
 * waits it says so and has no approve button. From the bottom of the screen on a phone. Focus goes to
 * the sheet itself, not to a button, so a held Enter key never approves.
 */
export function ApproveSheet({
  sheet,
  step,
  ways,
  notAsked,
  version,
  error,
  unsent = false,
  opener,
}: {
  sheet: ApproveSheetFlow
  step: ClassStep
  ways: WaysOn
  /** What the list and its class do not do as asked: seen before the approval. */
  notAsked: readonly InterpretationItem[]
  /** The class's current version, whose reading those items come from. */
  version: RevisionState
  error: string | null
  /** A wish stands in the message box, or a stored message is `kept` for later: the approval would leave it out. */
  unsent?: boolean | 'kept'
  /** The button that opened the sheet: focus goes back to it. */
  opener: RefObject<HTMLButtonElement | null>
}) {
  const t = useT()
  const changed = sheet.state === 'changed'
  return (
    <Dialog
      open={sheet.state !== 'closed'}
      onOpenChange={(open) => {
        if (!open) sheet.close()
      }}
    >
      <DialogContent
        data-testid="approve-sheet"
        className="flex flex-col gap-4 max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:max-h-[90%] max-sm:w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:pb-bar-pad"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          ;(event.currentTarget as HTMLElement | null)?.focus()
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          const button = opener.current
          // Once the class is approved the button waits, and a disabled button takes no focus.
          if (button !== null && !button.disabled) button.focus()
          else document.getElementById('main-content')?.focus({ preventScroll: true })
        }}
      >
        <DialogTitle className="mb-0 pr-12">{t('cw.approve.button')}</DialogTitle>
        <DialogDescription className="mb-0">{t('cw.sheet.intro')}</DialogDescription>
        <ul className="m-0 flex list-disc flex-col gap-1 pl-5">
          <li>{t('cw.sheet.workout')}</li>
          <li>{t('cw.sheet.playlist')}</li>
        </ul>
        {changed ? (
          <Notice>{t('cw.sheet.changed')}</Notice>
        ) : (
          <NotAskedOfVersion version={version} items={notAsked} before="approve" />
        )}
        {unsent !== false && !changed ? <UnsentWish kept={unsent === 'kept'} /> : null}
        {changed ? null : <StepWaitNotice live step={step} ways={ways} />}
        {error !== null ? <Notice kind="error">{error}</Notice> : null}
        <div className="flex flex-col gap-2 sm:flex-row-reverse sm:justify-start">
          {changed ? null : (
            <Button data-testid="approve-now" disabled={sheet.state !== 'open' || !sheet.armed} onClick={sheet.press}>
              {t('cw.approve.button')}
            </Button>
          )}
          <Button variant="secondary" onClick={sheet.close}>
            {changed ? t('dialog.close') : t('common.cancel')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
