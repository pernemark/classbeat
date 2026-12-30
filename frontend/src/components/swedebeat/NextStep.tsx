import { useId } from 'react'
import type { ClassSummary } from '../../api/classes'
import { getConnectionsView } from '../../api/connections'
import type { Handoff, SwedebeatMatch } from '../../api/swedebeatMatch'
import { Trans, useT } from '../../i18n/I18n'
import type { TFunction } from '../../i18n/t'
import { minutes } from '../../lib/songs'
import { Link } from '../../router/Router'
import { Notice } from '../forms'
import { StartNotice } from '../StartNotice'
import { WriteUnknown } from '../WriteUnknown'
import { Button } from '../ui/button'
import { Card, CardTitle } from '../ui/card'
import { Chip } from '../ui/chip'
import { ReconnectPrompt } from './ReconnectPrompt'
import { useNextStep } from './useNextStep'
import { MixPicker } from './NextStepMixes'
import { ReadFailed } from '../ReadFailed'
import { useRead } from '../../hooks/useRead'
import { dateTime } from '../../i18n/format'
import { NoticeIcon } from '../NoticeIcon'

/** Swedebeat joins songs with about this much overlap (ADR 0016 section 7). */
const CHANGE_SEC = 10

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
  const step = useNextStep(summary, onReload)
  const { handoff, loaded, read, expired, waiting, check, design, right, busy } = step
  // The user's "I use Swedebeat" (#525): starting this step and designing on the mix need it.
  // `unknown` when it could not be read: the page then claims nothing about the switch.
  const setting = useRead(getConnectionsView)
  const preference =
    setting.data !== undefined ? (setting.data.swedebeat.usesSwedebeat ? 'on' : 'off') : setting.failure !== null ? 'unknown' : null
  const titleId = useId()
  const needsPicker = handoff !== null && handoff.state !== 'verified' && handoff.verdict !== null && handoff.verdict !== 'ok'

  if (step.dismissed) {
    return (
      <Card role="region" aria-labelledby={titleId}>
        <CardTitle id={titleId}>{t('swnext.title')}</CardTitle>
        <p className="m-0 text-muted">{t('swnext.notNow')}</p>
        <p className="m-0">
          <Button
            variant="secondary"
            onClick={step.showAgain}
          >
            {t('swnext.showAgain')}
          </Button>
        </p>
      </Card>
    )
  }

  const verdict = handoff === null ? null : verdictText(handoff, t)
  const expectedSec = Math.max(match.swedebeatSec - CHANGE_SEC * Math.max(match.songs.length - 1, 0), 0)
  const verified = handoff?.state === 'verified'
  const checkButton = verified ? null : t(step.checked ? 'swnext.checkAgain' : 'swnext.made')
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
      {step.jobProblem !== null ? <Notice kind="error">{step.jobProblem}</Notice> : null}
      {step.reconnect ? <ReconnectPrompt /> : null}
      <StartNotice start={check} classId={summary.id} again={checkButton} />
      <StartNotice start={design} classId={summary.id} />
      <WriteUnknown write={right} check="unknown.look">
        {verified ? <></> : null}
      </WriteUnknown>
      {right.error ? <Notice kind="error">{right.error}</Notice> : null}
      {step.laterError ? <Notice kind="error">{step.laterError}</Notice> : null}
      {needsPicker ? (
        <MixPicker
          candidates={handoff.candidates}
          value={step.picked}
          onChange={step.setPicked}
        />
      ) : null}
      {verified ? (
        <div className="flex flex-wrap items-center gap-3">
          <Chip tone="ok">{t('swnext.verified')}</Chip>
          {preference === 'on' ? (
            <Button disabled={busy || summary.openJob !== null} onClick={step.startDesign}>
              {t('swnext.design')}
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-wrap gap-3">
          <Button disabled={busy || !loaded || (preference === 'off' && handoff === null)} onClick={step.press}>
            {checkButton}
          </Button>
          <Button variant="secondary" disabled={busy || check.pending} onClick={step.putOff}>
            {t('swnext.later')}
          </Button>
          {handoff !== null && (handoff.verdict === 'too_short' || handoff.verdict === 'too_long') ? (
            <Button variant="secondary" disabled={busy || check.pending || step.chosen === null} onClick={step.confirm}>
              {t('swnext.right')}
            </Button>
          ) : null}
        </div>
      )}
    </Card>
  )
}
