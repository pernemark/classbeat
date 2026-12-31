import { useEffect, useState } from 'react'
import type { ClassSummary } from '../../api/classes'
import { getConnections, getConnectionsView, type Connection } from '../../api/connections'
import { createMatchJob, getSwedebeatMatch, swedebeatError, needsReconnect } from '../../api/swedebeatMatch'
import { isFeatureOff } from '../../api/spotify'
import { useT } from '../../i18n/I18n'
import { Link, useRouter } from '../../router/Router'
import { useStart } from '../../hooks/useStart'
import { StartNotice } from '../StartNotice'
import { Button } from '../ui/button'
import { Card, CardTitle } from '../ui/card'
import { MatchCard } from './MatchCard'
import { NextStep } from './NextStep'
import { ReconnectPrompt } from './ReconnectPrompt'
import { useRead } from '../../hooks/useRead'
import { ReadFailed } from '../ReadFailed'
import { Loading } from '../Loading'

/**
 * The Swedebeat part of the class page (ADR 0016, B4). Nothing shows while the
 * `swedebeat_enabled` flag is off (the class answer then has no match key at all), and nothing
 * for a soundless class (no match, no hand-off: ADR 0007 amendment item 9, #530).
 */
export function SwedebeatSection({ summary, onReload }: { summary: ClassSummary; onReload: () => void }) {
  if (!summary.swedebeatOn || summary.soundless) return null
  return summary.swedebeatMatch === null ? (
    <StartMatch summary={summary} />
  ) : (
    <MatchSection summary={summary} pointer={summary.swedebeatMatch} onReload={onReload} />
  )
}

function useSwedebeatConnection(): Connection | null | undefined {
  const [found, setFound] = useState<Connection | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    getConnections().then(
      (all) => {
        if (live) setFound(all.find((c) => c.provider === 'swedebeat') ?? null)
      },
      () => {
        if (live) setFound(null)
      },
    )
    return () => {
      live = false
    }
  }, [])
  return found
}

/**
 * Starting a match is offered only to a user who said "I use Swedebeat" (#525); a match that already
 * exists still shows. When that could not be read, it is not known whether there is an offer: the retry
 * says no more than that.
 */
function StartMatch({ summary }: { summary: ClassSummary }) {
  const t = useT()
  const view = useRead(getConnectionsView)
  const action = useStart()
  const { navigate } = useRouter()
  const [reconnect, setReconnect] = useState(false)
  const listId = summary.songs.state === 'approved' ? summary.songs.revisionId : null
  if (listId === null) return null
  if (view.data === undefined) {
    return view.failure === null ? null : <ReadFailed failure={view.failure} reading={view.reading} onRetry={view.retry} />
  }
  if (!view.data.swedebeat.usesSwedebeat) return null
  const connection = view.data.connections.find((c) => c.provider === 'swedebeat') ?? null
  const ready = connection?.status === 'connected'

  const start = () => {
    if (connection === null) return
    const input = { class_id: summary.id, song_list_revision_id: listId, swedebeat_connection_id: connection.id }
    void action.start({
      scope: `swedebeat-match.${summary.id}.${listId}`,
      button: t('swstart.match'),
      task: (key, listener) => createMatchJob(input, key, listener),
      done: (job) => {
        navigate(`/jobs/${job.id}`)
      },
      describe: (error) => {
        if (needsReconnect(error)) setReconnect(true)
        return swedebeatError(error)
      },
    })
  }

  return (
    <Card role="region" aria-labelledby="swedebeat-start-title" className="flex flex-col gap-3">
      <CardTitle id="swedebeat-start-title">{t('swed.title')}</CardTitle>
      <p className="m-0 text-muted">{t('swstart.blurb')}</p>
      {connection === null ? (
        <p className="m-0">
          <Link to="/account#connections">{t('swstart.connectFirst')}</Link>
        </p>
      ) : null}
      {connection?.status === 'needs_reconnect' || reconnect ? <ReconnectPrompt /> : null}
      <StartNotice start={action} classId={summary.id} />
      <div>
        <Button disabled={!ready || action.busy || summary.openJob !== null} onClick={start}>
          {t('swstart.match')}
        </Button>
      </div>
    </Card>
  )
}


function MatchSection({
  summary,
  pointer,
  onReload,
}: {
  summary: ClassSummary
  pointer: { revisionId: string; approved: boolean }
  onReload: () => void
}) {
  const t = useT()
  const read = useRead(async (signal) => {
    try {
      return await getSwedebeatMatch(summary.id, pointer.revisionId, signal)
    } catch (error) {
      if (isFeatureOff(error)) return 'off' as const
      throw error
    }
  }, `${summary.id}/${pointer.revisionId}`)
  const connection = useSwedebeatConnection()

  const match = read.data
  if (match === 'off') return null
  if (match === undefined) {
    return read.failure === null ? (
      <Loading className="m-0 text-muted">{t('swstart.loading')}</Loading>
    ) : (
      <ReadFailed failure={read.failure} reading={read.reading} onRetry={read.retry} message={t('swstart.loadFailed')} />
    )
  }
  return (
    <>
      {connection?.status === 'needs_reconnect' ? <ReconnectPrompt /> : null}
      <MatchCard summary={summary} match={match} approved={pointer.approved} onReload={onReload} />
      {pointer.approved ? <NextStep summary={summary} match={match} onReload={onReload} /> : null}
    </>
  )
}
