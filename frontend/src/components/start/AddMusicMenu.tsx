import { Check, ChevronDown, Plus } from 'lucide-react'
import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import type { CatalogueKey } from '../../i18n/en'
import { useT } from '../../i18n/I18n'
import { cn } from '../../lib/cn'
import { MAX_MUSIC_TAGS, canAttach, isAttached, searchPlaylists, type MusicTags, type PlaylistTag } from './musicTags'

/**
 * "Add music" (ADR 0038 section 10.1): a closed disclosure with a search box over the user's Spotify playlists
 * and, where it is offered, "No music". Several playlists can be chosen (at most MAX_MUSIC_TAGS); the menu stays
 * open while the instructor chooses; Escape, its own button or a click outside the row closes it. Choosing an attached playlist
 * again removes it. The panel is not rendered while the menu is closed: the app has no Tailwind preflight, so
 * a `hidden` attribute beside a `flex` class would not hide it. No SwedeBeat mix or playlist is listed (ADR 0038 section 3).
 *
 * The panel is in the flow of the page: it takes a line of its own in the row it is used in (a flex-wrap row) and
 * pushes what follows down, so it never lies over the button under it (#1655). The outside click closes it on
 * `click`, not on `pointerdown`: closing earlier would move the pressed button away before its click landed.
 * Escape, pressed anywhere in the row, and the button return focus to the button. An opened panel is scrolled into view.
 */
export function AddMusicMenu({
  offered,
  none = 'composer.music.none',
  tags,
  noMusicOffered,
  onTogglePlaylist,
  onToggleNone,
  buttonRef,
}: {
  offered: readonly PlaylistTag[]
  /** Why there is no playlist to choose, when it is not that the list is empty. */
  none?: CatalogueKey
  tags: MusicTags
  noMusicOffered: boolean
  onTogglePlaylist: (tag: PlaylistTag) => void
  onToggleNone: () => void
  /** The "Add music" button, so the row can return focus to it after a tag is removed. */
  buttonRef: RefObject<HTMLButtonElement | null>
}) {
  const t = useT()
  const panelId = useId()
  const root = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  useEffect(() => {
    if (!open) return
    // The row (the control before the tags, the tags and this menu) is one place: removing a tag keeps the menu open.
    const row = root.current?.parentElement
    const outside = (event: MouseEvent) => {
      // The path is the one the click took, so it still holds when the pressed button is gone by now.
      if (row && !event.composedPath().includes(row)) setOpen(false)
    }
    // Escape closes it from anywhere in the row.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
      buttonRef.current?.focus()
    }
    document.addEventListener('click', outside)
    row?.addEventListener('keydown', escape)
    // Opened near the end of the screen it would be under what is fixed there (scroll-padding keeps that free).
    panel.current?.scrollIntoView({ block: 'nearest' })
    return () => {
      document.removeEventListener('click', outside)
      row?.removeEventListener('keydown', escape)
    }
  }, [open, buttonRef])
  const shown = searchPlaylists(offered, query)
  const full = !canAttach(tags)
  return (
    <div ref={root} className="contents">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          // Not every browser focuses a clicked button, and the focus may be in the panel that closes.
          if (open) buttonRef.current?.focus()
          setOpen((o) => !o)
        }}
        className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md border-2 border-dashed border-action-outline bg-surface hover:bg-raised px-4 text-[0.9375rem] font-semibold text-action-outline"
      >
        <Plus aria-hidden="true" size={16} strokeWidth={2.2} />
        {t('composer.music.add')}
        <ChevronDown aria-hidden="true" size={16} className={cn('transition-transform', open && 'rotate-180')} />
      </button>
      {open ? (
        <div className="w-full basis-full">
          <div
            ref={panel}
            id={panelId}
            role="group"
            aria-label={t('composer.music.panel')}
            className="flex max-w-[22rem] flex-col gap-2 edge-control rounded-lg bg-surface p-3"
          >
            <input
              type="search"
              aria-label={t('composer.music.search')}
              placeholder={t('composer.music.search')}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
              }}
              className="min-h-11 w-full edge-control rounded-md bg-bg px-3 text-base text-text placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            />
            <div className="flex max-h-64 flex-col gap-0.5 overflow-y-auto">
              {noMusicOffered ? <Option checked={tags.kind === 'none'} label={t('music.none')} onSelect={onToggleNone} /> : null}
              <span className="px-1 pb-0.5 pt-1.5 text-xs font-bold text-muted">{t('composer.music.group')}</span>
              {shown.map((tag) => {
                const checked = isAttached(tags, tag.id)
                return (
                  <Option
                    key={tag.id}
                    checked={checked}
                    disabled={full && !checked}
                    label={tag.name}
                    onSelect={() => {
                      onTogglePlaylist(tag)
                    }}
                  />
                )
              })}
              {shown.length === 0 ? <p className="m-0 px-2 py-2 text-muted">{t(offered.length === 0 ? none : 'start.music.noMatch')}</p> : null}
            </div>
            {full ? <p className="m-0 text-[0.8125rem] text-muted">{t('composer.music.limit', { max: MAX_MUSIC_TAGS })}</p> : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function Option({
  checked,
  disabled = false,
  label,
  onSelect,
}: {
  checked: boolean
  disabled?: boolean
  label: string
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={checked}
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        'flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-md border-0 px-2 text-left text-[0.9375rem] text-text disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'bg-raised' : 'bg-transparent hover:bg-raised',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex size-5 shrink-0 items-center justify-center rounded-sm border-[1.5px]',
          checked ? 'border-selected bg-selected text-on-selected' : 'border-muted bg-transparent',
        )}
      >
        {checked ? <Check size={12} strokeWidth={3} /> : null}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  )
}
