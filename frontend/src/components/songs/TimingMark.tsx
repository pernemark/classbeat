import type { Song } from '../../api/songs'
import { useT } from '../../i18n/I18n'
import { Chip } from '../ui/chip'

/**
 * A song's timing mark where the class's songs are listed: "Timing approximate" for a song whose
 * timing is approximate (ADR 0040 section 3), "No timing for this song" for one accepted with no
 * timing (ADR 0040, the #1577 amendment: its slot has MOWL's frame only); nothing otherwise.
 */
export function TimingMark({ timing }: { timing: Song['timing'] }) {
  const t = useT()
  if (timing === 'approximate') {
    return (
      <Chip tone="warn" data-testid="song-timing-approximate">
        {t('songs.list.timingApproximate')}
      </Chip>
    )
  }
  if (timing === 'untimed') {
    return (
      <Chip tone="warn" data-testid="song-untimed">
        {t('songs.list.untimed')}
      </Chip>
    )
  }
  return null
}
