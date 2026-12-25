import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { ApiError } from '../../api/client'
import type { ClassSummary } from '../../api/classes'
import { getConnectionsView } from '../../api/connections'
import { failureText } from '../../api/jobMessages'
import { getJob, isTerminal } from '../../api/jobs'
import {
  checkHandoff,
  designOnMix,
  getHandoff,
  needsReconnect,
  notNow,
  overrideHandoff,
  startHandoff,
  swedebeatError,
  type Handoff,
  type SwedebeatMatch,
} from '../../api/swedebeatMatch'
import { Trans, useT } from '../../i18n/I18n'
import type { TFunction } from '../../i18n/t'
import { minutes } from '../../lib/songs'
import { actionKey, dropActionKey } from '../../lib/submittedInput'
import { Link, useRouter } from '../../router/Router'
import { Notice, useAction } from '../forms'
import { Button } from '../ui/button'
import { Card, CardTitle } from '../ui/card'
import { Chip } from '../ui/chip'
import { ReconnectPrompt } from './ReconnectPrompt'
import { MixPicker } from './NextStepMixes'
import { ReadFailed } from '../ReadFailed'
import { useRead } from '../../hooks/useRead'
import { NoAnswerError } from '../../api/deadline'
import { slowPollGate } from '../../lib/readState'
import { dateTime } from '../../i18n/format'
import { NoticeIcon } from '../NoticeIcon'

/** Swedebeat joins songs with about this much overlap (ADR 0016 section 7). */
const CHANGE_SEC = 10

export const timing = { pollMs: 2000 }

/** The local date and time of an ISO instant; the text as given if it does not parse. */
function whenText(iso: string): string {
  return dateTime(iso)
}

function verdictText(handoff: Handoff, t: TFunction): { tone: 'ok' | 'warn'; text: string } | null {
  switch (handoff.verdict) {
    case 'ok':
      return { tone: 'ok', text: t('swnext.ok') }
    case 'too_short': {
      return {
        tone: 'warn',
        text:
          handoff.missingPositions.length > 0
            ? t('swnext.tooShortWhere', { positions: handoff.missingPositions.join(', ') })
            : t('swnext.tooShort'),
      }
    }
    case 'too_long':
      return {
        tone: 'warn',
        text: t('swnext.tooLong'),
      }
    case 'not_found':
      return {
        tone: 'warn',
        text: t('swnext.notFound'),
      }
    case null:
      return null
  }
}

/**
 * "Next, in the Swedebeat app" (ADR 0016 section 7): classbeat never creates the mix. The page
 * says what to do in the app and has two buttons, "I made the mix" (then "Check again") and "Not
 * now". A verdict never blocks: the user may pick which mix they made, or say it is the right one.
 */
export function NextStep({
  summary,
  match,
  onReload,
}: {
  summary: ClassSummary
  match: SwedebeatMatch
  onReload: () => void
}) {
  const t = useT()
  const classId = summary.id
  const [expired, setExpired] = useState(false)
  const read = useRead<Handoff | null>(async (signal) => {
    try {
      return await getHandoff(classId, signal)
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 410)) throw error
      setExpired(true)
      return null
    }
  }, classId)
  const handoff = read.data ?? null
  const setHandoff = read.replace
  const loaded = read.data !== undefined || read.failure !== null
  const [dismissed, setDismissed] = useState(false)
  const [reconnect, setReconnect] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const [waiting, setWaiting] = useState(false)
  const [jobProblem, setJobProblem] = useState<string | null>(null)
  // The user's "I use Swedebeat" (#525): starting this step and designing on the mix need it.
  // `unknown` when it could not be read: the page then claims nothing about the switch.
  const setting = useRead(getConnectionsView)
  const preference =
    setting.data !== undefined ? (setting.data.swedebeat.usesSwedebeat ? 'on' : 'off') : setting.failure !== null ? 'unknown' : null
  const action = useAction()
  const locked = useRef(false)
  const alive = useRef(true)
  const { navigate } = useRouter()
  const titleId = useId()

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const checked = handoff !== null && handoff.checkedAt !== null
  const needsPicker = handoff !== null && handoff.state !== 'verified' && handoff.verdict !== null && handoff.verdict !== 'ok'
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

  // The verify job is short; read the step again once it ends.
  const waitFor = useCallback(
    async (jobId: string) => {
      setWaiting(true)
      setJobProblem(null)
      try {
        const slow = slowPollGate()
        slow.answered() // the step is on screen: there is something to keep showing from the first poll
        for (;;) {
          await pause(timing.pollMs)
          if (!alive.current) return
          let job
          try {
            job = await getJob(jobId)
          } catch (error) {
            if (slow.tolerate(error)) continue // one slow answer is not a failure: ask again
            throw error
          }
          slow.answered()
          if (!isTerminal(job.state)) continue
          if (job.state === 'failed') {
            if (job.errorCategory === 'needs_reconnect') setReconnect(true)
            setJobProblem(failureText(job.errorCategory, job.kind).title)
          } else if (job.state !== 'completed') {
            setJobProblem(t('swnext.stopped'))
          }
          break
        }
        const fresh = await getHandoff(classId)
        if (alive.current && fresh !== null) setHandoff(fresh)
      } catch (error) {
        // The check was accepted: a read of it that brings nothing is not the check failing.
        if (!(error instanceof NoAnswerError)) throw error
        if (alive.current) setJobProblem(t('read.stale'))
      } finally {
        if (alive.current) setWaiting(false)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `t` follows the language, not the poll
    [classId, setHandoff],
  )

  const describe = (error: unknown) => {
    if (needsReconnect(error)) setReconnect(true)
    if (error instanceof ApiError && error.status === 410) {
      setExpired(true)
      setHandoff(null)
    }
    return swedebeatError(error)
  }

  const press = () => {
    if (locked.current) return
    locked.current = true
    setReconnect(false)
    setExpired(false)
    const scope = `swedebeat-check.${classId}.${handoff?.expiresAt ?? 'new'}.${handoff?.checkedAt ?? 'first'}.${picked ?? 'any'}`
    void action
      .run(async () => {
        let live = handoff
        if (live === null) live = await startHandoff(classId)
        setHandoff(live)
        const done = await checkHandoff(classId, picked, actionKey(scope))
        dropActionKey(scope)
        if (done.handoff !== null) setHandoff(done.handoff)
        if (done.jobId !== null) await waitFor(done.jobId)
      }, describe)
      .finally(() => {
        locked.current = false
      })
  }

  const chosen = picked ?? handoff?.mixId ?? (handoff?.candidates.length === 1 ? handoff.candidates[0]! : null)

  const confirm = () => {
    if (chosen === null) return
    void action.run(async () => {
      setHandoff(await overrideHandoff(classId, chosen))
    }, describe)
  }

  const design = () => {
    if (locked.current) return
    locked.current = true
    const scope = `swedebeat-design.${classId}.${handoff?.expiresAt ?? 'x'}`
    void action
      .run(async () => {
        const done = await designOnMix(classId, actionKey(scope))
        dropActionKey(scope)
        if (done.jobId !== null) navigate(`/jobs/${done.jobId}`)
        else onReload()
      }, describe)
      .finally(() => {
        locked.current = false
      })
  }

  const later = () => {
    void action.run(async () => {
      await notNow(classId)
      setDismissed(true)
    }, describe)
  }

  if (dismissed) {
    return (
      <Card role="region" aria-labelledby={titleId}>
        <CardTitle id={titleId}>{t('swnext.title')}</CardTitle>
        <p className="m-0 text-muted">{t('swnext.notNow')}</p>
        <p className="m-0">
          <Button
            variant="secondary"
            onClick={() => {
              setDismissed(false)
            }}
          >
            {t('swnext.showAgain')}
          </Button>
        </p>
      </Card>
    )
  }

  const verdict = handoff === null ? null : verdictText(handoff, t)
  const expectedSec = Math.max(match.swedebeatSec - CHANGE_SEC * Math.max(match.songs.length - 1, 0), 0)
  const busy = action.busy || waiting
  const verified = handoff?.state === 'verified'
  const playlist = summary.playlist?.name ?? null

  return (
    <Card role="region" aria-labelledby={titleId} className="flex flex-col gap-3" data-testid="next-step">
      <CardTitle id={titleId}>{t('swnext.title')}</CardTitle>
      <p className="m-0 text-muted" data-testid="next-facts">
        {playlist !== null ? (
          <>
            <Trans
              id="swnext.playlist"
              slots={{ name: <strong className="text-text">{playlist}</strong> }}
            />{' '}
          </>
        ) : null}
        {t('swnext.facts', { count: match.songs.length, length: minutes(expectedSec) })}
      </p>
      <ol className="m-0 flex list-decimal flex-col gap-1 pl-6 text-text">
        <li>{t('swnext.step1')}</li>
        <li>{playlist !== null ? t('swnext.step2Named', { name: playlist }) : t('swnext.step2')}</li>
        <li>{t('swnext.step3')}</li>
        <li>{t('swnext.step4')}</li>
      </ol>
      {handoff !== null && handoff.state !== 'verified' && !expired ? (
        <p className="m-0 text-muted" data-testid="handoff-expiry">
          {t('swnext.expiry', { when: whenText(handoff.expiresAt) })}
        </p>
      ) : null}
      {expired ? <Notice>{t('swnext.expired')}</Notice> : null}
      {read.data === undefined && read.failure !== null ? (
        <ReadFailed failure={read.failure} reading={read.reading} onRetry={read.retry} />
      ) : null}
      {loaded && verdict !== null ? (
        <p
          className="notice"
          data-kind={verdict.tone === 'ok' ? 'success' : 'info'}
          role="status"
          data-testid="verdict"
        >
          <NoticeIcon kind={verdict.tone === 'ok' ? 'success' : 'info'} />
          {verdict.text}
        </p>
      ) : null}
      {waiting ? (
        <p className="m-0 text-muted" role="status">
          {t('swnext.checking')}
        </p>
      ) : null}
      {preference === 'off' ? (
        <p className="m-0 text-muted" data-testid="needs-preference">
          <Trans
            id="swnext.prefOff"
            slots={{ link: <Link to="/account#connections">{t('swnext.accountPage')}</Link> }}
          />
        </p>
      ) : null}
      {setting.failure !== null && setting.data === undefined ? (
        <div data-testid="preference-unknown">
          <ReadFailed failure={setting.failure} reading={setting.reading} onRetry={setting.retry} message={t('swnext.prefUnknown')} />
        </div>
      ) : null}
      {jobProblem !== null ? <Notice kind="error">{jobProblem}</Notice> : null}
      {reconnect ? <ReconnectPrompt /> : null}
      {action.error ? <Notice kind="error">{action.error}</Notice> : null}
      {needsPicker ? (
        <MixPicker
          candidates={handoff.candidates}
          value={picked}
          onChange={setPicked}
        />
      ) : null}
      {verified ? (
        <div className="flex flex-wrap items-center gap-3">
          <Chip tone="ok">{t('swnext.verified')}</Chip>
          {preference === 'on' ? (
            <Button disabled={busy || summary.openJob !== null} onClick={design}>
              {t('swnext.design')}
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-wrap gap-3">
          <Button disabled={busy || !loaded || (preference === 'off' && handoff === null)} onClick={press}>
            {checked ? t('swnext.checkAgain') : t('swnext.made')}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={later}>
            {t('swnext.later')}
          </Button>
          {handoff !== null && (handoff.verdict === 'too_short' || handoff.verdict === 'too_long') ? (
            <Button variant="secondary" disabled={busy || chosen === null} onClick={confirm}>
              {t('swnext.right')}
            </Button>
          ) : null}
        </div>
      )}
    </Card>
  )
}
