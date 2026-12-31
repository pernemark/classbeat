import { useEffect, useState, type ReactNode } from 'react'
import { useT } from '../../i18n/I18n'
import { Notice } from '../forms'
import { Button } from '../ui/button'
import { MusicWarning } from './MusicWarning'
import { ReadFailed } from '../ReadFailed'
import { loadSource, type Source, type WithoutMowl } from './source'
import { Loading } from '../Loading'

export type ReadySource = Extract<Source, { status: 'ready' }>

/**
 * Asks MOWL, Spotify and Swedebeat what is on offer, and shows the loading, `no_mowl` and
 * "playlists failed" states the start screen and the advanced form share; `children` gets the
 * ready answer.
 */
export function SourceGate({
  children,
  onReady,
  withoutMowl,
}: {
  children: (source: ReadySource) => ReactNode
  /** Told whether the answer is ready, so a page can hold back what only makes sense with it (the start aside). */
  onReady?: (ready: boolean) => void
  /** Drawn in place of the MOWL notice for a user who may start before connecting it (ADR 0043 section 6). */
  withoutMowl?: (without: WithoutMowl) => ReactNode
}) {
  const t = useT()
  const [source, setSource] = useState<Source>({ status: 'loading' })
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const abort = new AbortController()
    void loadSource(abort.signal).then((loaded) => {
      if (loaded !== null && !abort.signal.aborted) setSource(loaded)
    })
    return () => {
      abort.abort()
    }
  }, [reload])

  const ready = source.status === 'ready'
  // Read again in place: the form under it keeps what was typed until a whole answer replaces the source.
  const unread =
    source.status === 'ready' &&
    ((source.songs.kind === 'off' && source.songs.unreachable === true) || source.swedebeat.kind === 'failed')
  const [reading, setReading] = useState(false)
  const reread = () => {
    setReading(true)
    void loadSource(new AbortController().signal).then((loaded) => {
      if (loaded?.status === 'ready') setSource(loaded)
      setReading(false)
    })
  }
  useEffect(() => {
    onReady?.(ready)
  }, [ready, onReady])

  return (
    <>
      {source.status === 'loading' ? <Loading className="m-0 text-muted">{t('newclass.loading')}</Loading> : null}
      {source.status !== 'no_mowl' ? null : source.without !== undefined && withoutMowl !== undefined ? (
        withoutMowl(source.without)
      ) : (
        <MusicWarning reconnect={source.reconnect} />
      )}
      {source.status === 'playlists_failed' ? (
        <>
          <Notice kind="error">{t(source.message)}</Notice>
          <p className="m-0">
            <Button
              variant="secondary"
              onClick={() => {
                setSource({ status: 'loading' })
                setReload((n) => n + 1)
              }}
            >
              {t('common.tryAgain')}
            </Button>
          </p>
        </>
      ) : null}
      {unread ? <ReadFailed failure="failed" reading={reading} onRetry={reread} /> : null}
      {source.status === 'ready' ? children(source) : null}
    </>
  )
}
