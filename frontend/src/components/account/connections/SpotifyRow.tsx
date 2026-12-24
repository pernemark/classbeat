import { useEffect, useState } from 'react'
import { getSpotifyStatus, type SpotifyStatus } from '../../../api/spotify'
import { useT } from '../../../i18n/I18n'
import { useRouter } from '../../../router/Router'
import { Button } from '../../ui/button'
import { ConnectionTile } from './ConnectionTile'
import { SpotifyDialog } from './SpotifyDialog'
import { SPOTIFY_ICON } from './spotifyIcon'
import { ConnectionUnread } from './ConnectionUnread'
import { useRead } from '../../../hooks/useRead'

/** The address that opens the Spotify dialog, and where Spotify's callback lands (`?result=`). */
export const SPOTIFY_PATH = '/account/spotify'

/**
 * The Spotify row of Account, Connections and its dialog. The row is left out while song picking
 * is switched off (no status). `/account/spotify` (links from Home, the music pages, the song
 * screens, and the return from Spotify) opens the dialog; closing it goes back to
 * `/account#connections`, so the callback result is not shown twice.
 */
export function SpotifyRow({
  onStatus,
  held = false,
}: {
  /** Called once the status is read, never for one that could not be; null: song picking is switched off. */
  onStatus?: (status: SpotifyStatus['status'] | null) => void
  /** The connections list has a Spotify row for this user. */
  held?: boolean
}) {
  const t = useT()
  const { path, navigate } = useRouter()
  const fromAddress = path === SPOTIFY_PATH
  const read = useRead(getSpotifyStatus)
  const status = read.data ?? null
  const [open, setOpen] = useState(fromAddress)

  // A link to /account/spotify while Connections is already shown opens the dialog too.
  const [wasFromAddress, setWasFromAddress] = useState(fromAddress)
  if (fromAddress !== wasFromAddress) {
    setWasFromAddress(fromAddress)
    if (fromAddress) setOpen(true)
  }

  useEffect(() => {
    if (read.data !== undefined) onStatus?.(read.data?.status ?? null)
  }, [read.data, onStatus])

  const close = () => {
    setOpen(false)
    if (fromAddress) navigate('/account#connections', { replace: true, scroll: false })
  }
  const notConnected = status?.status === 'not_connected'

  return (
    <>
      {read.data === undefined && read.failure !== null ? (
        <ConnectionUnread name={held || fromAddress ? t('spot.title') : null} failure={read.failure} reading={read.reading} onRetry={read.retry} />
      ) : null}
      {status !== null ? (
        <ConnectionTile
          testId="connection-spotify"
          mark={SPOTIFY_ICON}
          name={t('spot.title')}
          optional={false} // a class with music needs it (roadmap Amendment 25)
          state={notConnected ? 'none' : status.status === 'connected' ? 'connected' : 'again'}
          pill={
            notConnected ? (
              t('conn.notConnected')
            ) : (
              <span data-testid="spotify-summary-status">
                {status.status === 'connected' ? t('mowl.statusConnected') : t('mowl.statusAgain')}
              </span>
            )
          }
          detail={t('conn.spotify.purpose')}
          action={
            <Button
              variant="secondary"
              aria-label={notConnected ? t('spot.connect') : t('spot.manage')}
              onClick={() => {
                setOpen(true)
              }}
            >
              {notConnected ? t('conn.connect') : t('conn.manage')}
            </Button>
          }
        />
      ) : null}
      <SpotifyDialog open={open} onClose={close} onStatus={read.replace} />
    </>
  )
}
