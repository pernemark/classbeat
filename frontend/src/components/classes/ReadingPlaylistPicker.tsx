import { ApiError } from '../../api/client'
import { getMowlPlaylists } from '../../api/jobs'
import { useT } from '../../i18n/I18n'
import { MusicTagRow } from '../start/MusicTagRow'
import { togglePlaylist, type MusicTags, type PlaylistTag } from '../start/musicTags'
import { useRead } from '../../hooks/useRead'
import { ConnectMowl } from '../connect/ConnectMowl'
import { ReadFailed } from '../ReadFailed'
import { Loading } from '../Loading'

/**
 * The playlist picker of the confirm screen (#1538), shown under the closed "Use one of my
 * playlists" answer: the instructor's Spotify playlists as MOWL lists them (the list of the start
 * screen's "Add music", read when the picker first shows), at most five, each once. The ids are sent
 * with the re-read; the server checks them again. No mix is offered (ADR 0038 section 3).
 */
export function ReadingPlaylistPicker({ tags, onChange }: { tags: MusicTags; onChange: (tags: MusicTags) => void }) {
  const t = useT()
  // The list is MOWL's: a user with no connection is asked for it here (ADR 0043 section 6).
  const { data, failure, reading, retry, reload } = useRead((signal) =>
    getMowlPlaylists(signal).catch((error: unknown) => {
      if (error instanceof ApiError && error.reason === 'not_connected') return null
      throw error
    }),
  )
  if (data === null) return <ConnectMowl why="connect.mowl.playlists" onConnected={() => void reload()} />
  if (data === undefined) {
    return failure === null ? (
      <Loading className="m-0 text-muted" role="status" aria-busy="true" />
    ) : (
      <ReadFailed failure={failure} reading={reading} onRetry={retry} />
    )
  }
  const offered: readonly PlaylistTag[] = data.map((p) => ({ id: p.spotifyPlaylistId, name: p.name }))
  return (
    <div className="flex flex-col gap-2" data-testid="reading-playlists">
      <p className="m-0 text-[0.875rem] text-muted">{t('cw.music.playlists.hint')}</p>
      <MusicTagRow
        offered={offered}
        tags={tags}
        noMusicOffered={false}
        onTogglePlaylist={(tag) => {
          onChange(togglePlaylist(tags, tag))
        }}
        onToggleNone={() => undefined}
      />
    </div>
  )
}
