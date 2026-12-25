import { X } from 'lucide-react'
import { useRef, type ReactNode } from 'react'
import type { CatalogueKey } from '../../i18n/en'
import { useT } from '../../i18n/I18n'
import { AddMusicMenu } from './AddMusicMenu'
import { attachedPlaylists, type MusicTags, type PlaylistTag } from './musicTags'

/**
 * The row under the text box: `lead` (the sport select), the attached-music tags, each with its name and a remove
 * button, then "Add music". The menu panel takes a line of its own at the end of the row. Removing a tag returns focus to "Add music" (the tag is gone).
 */
export function MusicTagRow({
  lead,
  offered,
  none,
  tags,
  noMusicOffered,
  onTogglePlaylist,
  onToggleNone,
}: {
  lead?: ReactNode
  offered: readonly PlaylistTag[]
  /** Said in the menu when `offered` is empty for another reason than that the list is (`AddMusicMenu`). */
  none?: CatalogueKey
  tags: MusicTags
  noMusicOffered: boolean
  onTogglePlaylist: (tag: PlaylistTag) => void
  onToggleNone: () => void
}) {
  const t = useT()
  const addButton = useRef<HTMLButtonElement>(null)
  const removed = (remove: () => void) => () => {
    remove()
    addButton.current?.focus()
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {lead}
      <ul className="m-0 flex min-w-0 list-none flex-wrap gap-2 p-0 empty:hidden" aria-label={t('composer.music.attached')}>
        {tags.kind === 'none' ? (
          <Tag name={t('music.none')} onRemove={removed(onToggleNone)} />
        ) : (
          attachedPlaylists(tags).map((tag) => (
            <Tag
              key={tag.id}
              name={tag.name}
              source={t('composer.music.source')}
              onRemove={removed(() => {
                onTogglePlaylist(tag)
              })}
            />
          ))
        )}
      </ul>
      <AddMusicMenu
        offered={offered}
        none={none}
        tags={tags}
        noMusicOffered={noMusicOffered}
        onTogglePlaylist={onTogglePlaylist}
        onToggleNone={onToggleNone}
        buttonRef={addButton}
      />
    </div>
  )
}

function Tag({ name, source, onRemove }: { name: string; source?: string; onRemove: () => void }) {
  const t = useT()
  return (
    <li className="inline-flex min-w-0 max-w-full items-center gap-2 edge-control rounded-md bg-bg pl-3.5 text-sm text-text">
      <span className="min-w-0 truncate font-semibold">{name}</span>
      {source ? <span className="shrink-0 text-muted">{source}</span> : null}
      <button
        type="button"
        aria-label={t('composer.music.remove', { name })}
        onClick={onRemove}
        className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent text-text hover:bg-raised"
      >
        <X aria-hidden="true" size={14} strokeWidth={2.2} />
      </button>
    </li>
  )
}
