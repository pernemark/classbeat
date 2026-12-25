import { Ellipsis } from 'lucide-react'
import { useRef, useState } from 'react'
import type { ClassSummary } from '../../api/classes'
import { PLAYER_PATH } from '../../api/player'
import { useT } from '../../i18n/I18n'
import { Link } from '../../router/Router'
import { Button } from '../ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { DuplicateClass } from './DuplicateClass'
import type { PlayerFlow } from './useSendToPlayer'

/**
 * The class header's "…" menu. On a narrow screen (`folded`) it also holds the actions that are
 * buttons on a wide one, with the same names and in the same order: Send to player, Change songs
 * and Duplicate, before the versions and the delete.
 */
export function ClassHeaderMenu({
  summary,
  player,
  folded,
  early,
  viewingId,
  versionNumber,
  canChangeSongs,
  deleting,
  onGoTo,
  onDelete,
}: {
  summary: ClassSummary
  player: PlayerFlow
  folded: boolean
  /** Before the first version: nothing to send or copy yet. */
  early: boolean
  viewingId: string | null
  versionNumber: number | null
  canChangeSongs: boolean
  deleting: boolean
  onGoTo: (id: string) => void
  onDelete: () => void
}) {
  const t = useT()
  const trigger = useRef<HTMLButtonElement>(null)
  const [duplicating, setDuplicating] = useState(false)
  // The send's confirmation takes the focus, and this item is gone once it is asked: the closing
  // menu must not take the focus back.
  const asking = useRef(false)
  const status = player.player?.status
  const send = folded && !early && player.offered && !player.confirming
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button ref={trigger} variant="secondary" aria-label={t('class.page.moreActions')}>
            <Ellipsis aria-hidden="true" size={18} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          // Delete class moves focus to its confirmation card, Duplicate into its dialog and Send to
          // player to its confirmation; the menu must not take it back.
          onCloseAutoFocus={(event) => {
            if (deleting || duplicating || asking.current) event.preventDefault()
            asking.current = false
          }}
        >
          {send && (status === 'not_connected' || status === 'needs_reconnect') ? (
            <DropdownMenuItem asChild>
              <Link to={PLAYER_PATH}>{t(status === 'not_connected' ? 'player.send.connectFirst' : 'player.send.reconnectFirst')}</Link>
            </DropdownMenuItem>
          ) : send ? (
            <DropdownMenuItem
              disabled={!player.canSend}
              onSelect={() => {
                asking.current = true
                player.setConfirming(true)
              }}
            >
              {player.ended?.job.state === 'completed' ? t('player.send.again') : t('player.send.button')}
            </DropdownMenuItem>
          ) : null}
          {folded && canChangeSongs ? (
            <DropdownMenuItem
              onSelect={() => {
                onGoTo('change-songs')
              }}
            >
              {t('class.page.changeSongs')}
            </DropdownMenuItem>
          ) : null}
          {folded && !early && viewingId !== null ? (
            <DropdownMenuItem
              onSelect={() => {
                setDuplicating(true)
              }}
            >
              {t('class.duplicate.label')}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            onSelect={() => {
              onGoTo('versions')
            }}
          >
            {t('class.versions')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onDelete}>{t('class.page.deleteClass')}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {duplicating ? (
        <DuplicateClass
          classId={summary.id}
          title={summary.title}
          revisionId={viewingId}
          versionNumber={versionNumber}
          onClosed={() => {
            setDuplicating(false)
            trigger.current?.focus()
          }}
        />
      ) : null}
    </>
  )
}
