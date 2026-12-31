import { getConnections, type Connection } from '../api/connections'
import { getClassPlaylists } from '../api/music'
import { getSpotifyStatus, type SpotifyStatus } from '../api/spotify'
import { useT } from '../i18n/I18n'
import { RequireAuth } from '../components/RequireAuth'
import { MadeCard } from '../components/music/MusicTiles'
import { SpotifyAttributionPill } from '../components/music/SpotifyAttributionPill'
import { Button } from '../components/ui/button'
import { Card, CardContent, CardTitle } from '../components/ui/card'
import { PageHeading } from '../components/ui/page-heading'
import { Link } from '../router/Router'
import { useRead } from '../hooks/useRead'
import { ReadFailed } from '../components/ReadFailed'
import { Loading } from '../components/Loading'

/** Whether to offer "Connect Spotify": only when song picking is on and Spotify is not connected. */
function needsSpotifyConnect(status: SpotifyStatus | null, connections: readonly Connection[]): boolean {
  if (status === null) return false
  const spotify = connections.find((c) => c.provider === 'spotify')
  return spotify === undefined || spotify.status !== 'connected' || status.status !== 'connected'
}

/** Music (ADR 0013 sections 4 and 9): the playlists classbeat made, and the Spotify connect card. */
export function MusicPage() {
  return (
    <RequireAuth>
      <Music />
    </RequireAuth>
  )
}

function Music() {
  const t = useT()
  const connections = useRead(getConnections)
  const spotify = useRead(getSpotifyStatus)
  const made = useRead(getClassPlaylists)
  const showConnect =
    spotify.data !== undefined &&
    connections.data !== undefined &&
    needsSpotifyConnect(spotify.data, connections.data)
  // Unread, the page cannot say whether there is something to connect: it says that, not nothing. A status
  // that was read as "off" needs no second answer.
  const unread = spotify.data === null ? [] : [spotify, connections].filter((r) => r.data === undefined && r.failure !== null)
  const unreadFailure = unread[0]?.failure ?? null
  // The logo is shown only when the page lists Spotify content: not while loading, empty or failed.
  const showsSpotifyContent = (made.data?.length ?? 0) > 0
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-10">
      <div className="flex flex-col items-start gap-4">
        <PageHeading eyebrow={t('music.page.eyebrow')} title={t('music.page.title')} intro={t('music.page.subtitle')} />
        {showsSpotifyContent ? <SpotifyAttributionPill /> : null}
      </div>
      {showConnect ? (
        <Card role="region" aria-labelledby="connect-title" className="flex flex-col gap-3">
          <CardTitle id="connect-title" className="mb-0">
            {t('music.page.connectTitle')}
          </CardTitle>
          <CardContent>{t('music.page.connectText')}</CardContent>
          <div>
            <Button asChild>
              <Link to="/account/spotify">{t('music.page.connectButton')}</Link>
            </Button>
          </div>
        </Card>
      ) : null}
      {unreadFailure !== null ? (
        <ReadFailed
          failure={unreadFailure}
          reading={unread.some((r) => r.reading)}
          onRetry={() => {
            for (const r of unread) r.retry()
          }}
        />
      ) : null}
      <section aria-labelledby="made-title" className="flex flex-col gap-4">
        <PageHeading as="h2" size="section" titleId="made-title" title={t('music.page.madeTitle')} />
        {made.data === undefined && made.failure === null ? <Loading className="m-0 text-muted">{t('music.page.madeLoading')}</Loading> : null}
        {made.data === undefined && made.failure !== null ? (
          <ReadFailed failure={made.failure} reading={made.reading} onRetry={made.retry} message={t('music.page.madeFailed')} />
        ) : null}
        {made.data !== undefined && made.data.length === 0 ? (
          <p className="m-0 text-muted">{t('music.page.madeEmpty')}</p>
        ) : null}
        {made.data !== undefined && made.data.length > 0 ? (
          <ul className="m-0 grid list-none grid-cols-1 gap-5 p-0 sm:grid-cols-2 lg:grid-cols-3">
            {made.data.map((p) => (
              <li key={`${p.classId}-${p.name}`}>
                <MadeCard playlist={p} />
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  )
}
