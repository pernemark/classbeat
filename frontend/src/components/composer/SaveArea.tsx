import type { WorkspaceState } from '../../lib/composer/chip'
import { savesByHand, type ClassStep } from '../../lib/composer/classStep_policy'
import type { InterpretationItem } from '../../api/interpretationItems'
import { useT } from '../../i18n/I18n'
import { NotAskedBefore } from '../classes/NotAskedBefore'
import { SaveNotices } from '../classes/SavePanel'
import type { SaveFlow } from '../classes/useSaveFlow'

/**
 * What belongs to saving a draft by hand, under the title line (ADR 0038 sections 7 and 10.2). The
 * button that starts it is the class's next step (`StepAction`); here are what the draft does not do
 * as asked, and the class page's own confirmation, progress and outcome (`SaveNotices`). While the
 * confirmation is open the list is inside it, so it is read before the save is confirmed. When the
 * server says the final songs differed (`phase2.state` is `differed`: the draft was re-designed and is
 * not saved by itself) the note asks the instructor to check the class; it goes once that draft is
 * saved and up to date.
 */
export function SaveArea({
  flow,
  step,
  chip,
  currentOrigin,
  differed,
  notAsked = [],
}: {
  flow: SaveFlow
  step: ClassStep
  chip: WorkspaceState
  currentOrigin: string | null
  /** The class answer's `phase2.state === 'differed'`. */
  differed: boolean
  /** The draft's Not as asked items, shown before Save. */
  notAsked?: readonly InterpretationItem[]
}) {
  const t = useT()
  const showDiffered = differed && savesByHand(chip, currentOrigin) && !(flow.hasSaved && flow.upToDate)
  const list = <NotAskedBefore items={notAsked} before="save" />
  return (
    <section aria-label={t('cw.save.region')} data-testid="save-area" className="flex flex-col gap-3 empty:hidden">
      {showDiffered ? <p className="m-0 text-[0.9375rem] text-muted">{t('cw.approve.differed')}</p> : null}
      {step.kind === 'save' || step.kind === 'update' ? list : null}
      <SaveNotices flow={flow} before={list} said={step.kind === 'none' ? null : step.wait} />
    </section>
  )
}
