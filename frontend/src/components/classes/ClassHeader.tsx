import { lazy, Suspense, useRef, useState } from 'react'
import type { ClassSummary } from '../../api/classes'
import type { InterpretationItem } from '../../api/interpretationItems'
import { classStatus } from '../../lib/classCards'
import { useT } from '../../i18n/I18n'
import { Button } from '../ui/button'
import { Chip } from '../ui/chip'
import { PageHeading } from '../ui/page-heading'
import { useNarrow } from '../../hooks/useNarrow'
import { FitTitle } from '../ui/fit-title'
import { ClassHeaderMenu } from './ClassHeaderMenu'
import { DuplicateClass } from './DuplicateClass'
import { NotAskedBefore } from './NotAskedBefore'
import { SaveActions, SaveNotices, SaveStatus } from './SavePanel'
import { SendToPlayerActions } from './SendToPlayer'
import type { SaveFlow } from './useSaveFlow'
import type { PlayerFlow } from './useSendToPlayer'
import { ClassStages, type ClassStage } from './ClassStages'

// The confirmation, progress and outcome of a send load when a send has something to show.
const SendToPlayerNotices = lazy(() => import('./SendToPlayerNotices'))
// What the player holds of the class, for a user who has the player.
const PlayerSentState = lazy(() => import('./SendToPlayerNotices').then((m) => ({ default: m.PlayerSentState })))

/**
 * The header of the class page (ADR 0028 section 5: the primary action is not buried). The title has
 * its own line; the state chips are on the next, with Save to MOWL, Send to player and the other actions
 * on its right (they wrap, the primary one first). The confirmation, progress and
 * outcome of a save show under the row, still inside the header.
 */
export function ClassHeader({
  summary,
  flow,
  player,
  viewingId,
  versionNumber,
  versionLine = null,
  canChangeSongs,
  deleting,
  onGoTo,
  onDelete,
  early = null,
  notAsked = [],
}: {
  summary: ClassSummary
  flow: SaveFlow
  player: PlayerFlow
  viewingId: string | null
  versionNumber: number | null
  /** The shown version's "Version 1, first design" line, the heading's intro. */
  versionLine?: string | null
  canChangeSongs: boolean
  deleting: boolean
  onGoTo: (id: string) => void
  onDelete: () => void
  /** The shown version's Not as asked items, so a difference is seen before Save. */
  notAsked?: readonly InterpretationItem[]
  /**
   * Before the first version (owner, 2026-11-28): the stage the class is at. The header then shows the
   * stages instead of the save and send actions and their notices, which have nothing to act on yet.
   */
  early?: ClassStage | null
}) {
  const t = useT()
  const status = classStatus(summary)
  const narrow = useNarrow()
  const [duplicating, setDuplicating] = useState(false)
  const duplicateButton = useRef<HTMLButtonElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  // On a phone the chip is not said a second time under it: not saved yet, or saved and up to date.
  const saidByChip = narrow && summary.openJob === null && !flow.detached && (!flow.hasSaved || flow.upToDate)
  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      {early === null ? <SaveActions flow={flow} /> : null}
      {early === null && !narrow ? <SendToPlayerActions flow={player} /> : null}
      {canChangeSongs && !narrow ? (
        <Button
          variant="secondary"
          onClick={() => {
            onGoTo('change-songs')
          }}
        >
          {t('class.page.changeSongs')}
        </Button>
      ) : null}
      {early === null && !narrow && viewingId !== null ? (
        <Button
          ref={duplicateButton}
          variant="secondary"
          aria-haspopup="dialog"
          aria-expanded={duplicating}
          aria-label={t('class.duplicate.trigger', { label: t('class.duplicate.label'), title: summary.title })}
          onClick={() => {
            setDuplicating(true)
          }}
        >
          {t('class.duplicate.label')}
        </Button>
      ) : null}
      <ClassHeaderMenu
        player={player}
        folded={narrow}
        early={early !== null}
        viewingId={viewingId}
        canChangeSongs={canChangeSongs}
        deleting={deleting}
        duplicating={duplicating}
        onDuplicate={() => {
          setDuplicating(true)
        }}
        triggerRef={menuButton}
        onGoTo={onGoTo}
        onDelete={onDelete}
      />
    </div>
  )
  return (
    <header data-testid="class-header" className="flex flex-col gap-2 lg:gap-3">
      {/* On a phone the label and the version's line are left out: the chip says the version. */}
      <FitTitle title={summary.title}>
        <PageHeading
          eyebrow={narrow ? null : t('class.page.eyebrow')}
          title={summary.title}
          titleClassName={narrow ? 'title-fit break-words text-3xl' : 'break-words'}
          intro={narrow ? null : versionLine}
        />
      </FitTitle>
      {/* The title has the width to itself (ADR 0043); the chips and the actions are the line under it. */}
      {early !== null ? <ClassStages current={early} /> : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {early === null ? (
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone={status.tone}>{status.label}</Chip>
            {summary.sport === 'running' ? <Chip data-testid="sport">{t('class.page.running')}</Chip> : null}
            {summary.soundless ? <Chip data-testid="soundless">{t('class.page.noMusic')}</Chip> : null}
          </div>
        ) : null}
        {actions}
      </div>
      {/* One dialog for both ways in, outside what a change of width swaps: it stays open and keeps the typed name. */}
      {duplicating ? (
        <DuplicateClass
          classId={summary.id}
          title={summary.title}
          revisionId={viewingId}
          versionNumber={versionNumber}
          onClosed={() => {
            setDuplicating(false)
            // The button that opened it, or the menu's where the window is narrow by now.
            ;(duplicateButton.current ?? menuButton.current)?.focus()
          }}
        />
      ) : null}
      {early !== null ? null : (
        <>
          {saidByChip ? null : <SaveStatus flow={flow} />}
          <NotAskedBefore items={notAsked} before="save" />
          {player.showsState ? (
            <Suspense fallback={null}>
              <PlayerSentState summary={summary} />
            </Suspense>
          ) : null}
          <SaveNotices flow={flow} />
          {player.active ? (
            <Suspense fallback={null}>
              <SendToPlayerNotices flow={player} />
            </Suspense>
          ) : null}
        </>
      )}
    </header>
  )
}
