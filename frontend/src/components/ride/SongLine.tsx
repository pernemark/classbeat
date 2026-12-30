import { useT } from '../../i18n/I18n'
import type { ReadySongs } from '../../lib/songMarks_calc'

/**
 * "5 of 11 songs ready", and that the count started again when it has (#1665). Put it inside a live
 * region; nothing is rendered when the job has told of no song.
 */
export function SongLine({ songs }: { songs: ReadySongs | null }) {
  const t = useT()
  if (songs === null) return null
  return (
    <>
      {songs.counted && songs.of !== null ? (
        <p className="m-0 font-semibold text-text tabular-nums" data-testid="songs-ready">
          {t('job.songs.ready', { ready: songs.positions.length, count: songs.of })}
        </p>
      ) : null}
      {songs.restarted ? <p className="m-0">{t('job.songs.restarted')}</p> : null}
    </>
  )
}
