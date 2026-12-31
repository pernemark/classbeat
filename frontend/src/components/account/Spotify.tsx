import { useEffect, useId, useState } from 'react'
import { ApiError } from '../../api/client'
import { errorMessage } from '../../api/messages'
import {
  disconnectSpotify,
  getSpotifyStatus,
  startSpotify,
  type SpotifyStatus,
} from '../../api/spotify'
import { sentenceText } from '../../api/sentences'
import { parseRetryAfter, spotifySentence } from '../../api/spotifyMessages'
import { useCheckedWrite } from '../../hooks/useCheckedWrite'
import { useMounted } from '../../hooks/useMounted'
import { useGuard, type Asked } from '../../auth/prompts'
import type { CatalogueKey } from '../../i18n/en'
import { useT } from '../../i18n/I18n'
import { t as translate } from '../../i18n/t'
import { goToProvider } from '../../lib/navigation'
import { useQuery } from '../../router/Router'
import { Notice, useAction } from '../forms'
import { Details } from '../ui/details'
import { ConsentSwitch } from './ConsentSwitch'
import { SpotifyPreview } from './SpotifyPreview'
import { SpotifyWizard } from './SpotifyWizard'
import { ReadFailed } from '../ReadFailed'
import { ReadStale } from '../ReadStale'
import { useRead } from '../../hooks/useRead'
import { NoticeIcon } from '../NoticeIcon'
import { Button } from '../ui/button'
import { WriteUnknown } from '../WriteUnknown'
import { Loading } from '../Loading'

// ADR 0009 section 2 (the wizard), 7 (what Disconnect and a changed Client ID delete), 8 (the
// sentences) and 9 (the consent). Nothing here prints a token, a Spotify id or a secret, and no
// field asks for a Client Secret: Spotify sign-in is PKCE.

const STATUS_TEXT: Record<string, CatalogueKey> = {
  connected: 'mowl.statusConnected',
  needs_reconnect: 'mowl.statusAgain',
  not_connected: 'spot.notConnected',
}

function statusKey(status: string): CatalogueKey {
  return (Object.hasOwn(STATUS_TEXT, status) ? STATUS_TEXT[status] : undefined) ?? 'spot.notConnected'
}

function startError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 422) return translate('spot.invalidClientId')
    if (error.status === 404 && error.reason === 'feature_off') return translate('spot.featureOff')
  }
  return errorMessage(error)
}

/** What the way to Spotify is for, in the words of the button that starts it. */
function startAsked(clientId: string, preview: boolean, confirm: boolean, now: SpotifyStatus | null | undefined): Asked {
  if (confirm) return { text: 'guard.do.spotSwitch', destructive: true }
  if (now?.status !== 'connected') return { text: now?.status === 'needs_reconnect' ? 'spot.connectAgain' : 'spot.connect' }
  return preview && clientId === now.clientId ? { text: 'spot.previewEnable' } : { text: 'spot.changeId', destructive: true }
}

type Dialog = 'disconnect' | 'change' | null

function useSpotifyStatus() {
  const read = useRead(getSpotifyStatus)
  const { data: status, failure, reading, retry, reload, replace } = read
  return { read, status, failure, reading, retry, reload, replace }
}

/**
 * The body of the Spotify dialog on Account, Connections: the callback result (`?result=` on
 * /account/spotify), the status, the wizard, Change Client ID, Disconnect and the consent step.
 * `onStatus` hears every status it loads, so the Connections row stays in step.
 */
export function SpotifyConnection({ onStatus }: { onStatus?: (status: SpotifyStatus | null) => void }) {
  const t = useT()
  const guard = useGuard()
  const mounted = useMounted()
  const query = useQuery()
  const result = query.get('result')
  const retryAfter = parseRetryAfter(query.get('retry_after'))
  const { read, status, failure, reading, retry, reload, replace } = useSpotifyStatus()
  const [note, setNote] = useState<string | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [changing, setChanging] = useState(false)
  const action = useAction()
  const off = useCheckedWrite({ read: getSpotifyStatus, show: replace, sure: true })
  // No connect while a disconnect may still arrive: it would take the new connection away.
  const busy = action.busy || off.busy
  const workingId = useId()
  // After `account_changed` the next start carries the user's confirmation.
  const confirmSwitch = result === 'account_changed'

  useEffect(() => {
    if (status !== undefined) onStatus?.(status)
  }, [status, onStatus])

  const disconnect = () => {
    setNote(null)
    setDialog(null)
    action.clear()
    void off.send((listener) => guard({ text: 'spot.disconnect', destructive: true }, disconnectSpotify, listener), {
      went: (seen) => seen === null || seen.status === 'not_connected',
      done: async (_answer, seen) => {
        if (seen === null) await reload()
        setNote(t('spot.disconnected'))
      },
    })
  }

  const start = (clientId: string, preview: boolean, confirm = confirmSwitch) => {
    setNote(null)
    off.clear()
    void action.run(async () => {
      const url = await guard(startAsked(clientId, preview, confirm, status), ({ still }) =>
        startSpotify(clientId, confirm, preview, still),
      )
      if (mounted()) goToProvider(url)
    }, startError)
  }

  if (status === undefined) {
    return failure === null ? (
      <Loading>{t('spot.loading')}</Loading>
    ) : (
      <ReadFailed failure={failure} reading={reading} onRetry={retry} message={t('spot.loadFailed')} />
    )
  }
  if (status === null) return <Notice>{t('spot.featureOff')}</Notice>

  const error = action.error ?? off.error
  const connected = status.status === 'connected'
  const lastError =
    status.lastError === null
      ? null
      : (sentenceText(t, status.lastErrorSentence, status.lastErrorMessage) ??
        spotifySentence(status.lastError))
  const secondary = 'button button--secondary'

  return (
    <div className="flex flex-col gap-4">
      {result === 'connected' ? (
        <Notice kind="success">{t('spot.connected')}</Notice>
      ) : result ? (
        <Notice kind={confirmSwitch ? 'warning' : 'error'}>{spotifySentence(result, retryAfter)}</Notice>
      ) : null}
      <WriteUnknown write={off}>{note ? <Notice kind="success">{note}</Notice> : null}</WriteUnknown>
      {error ? <Notice kind="error">{error}</Notice> : null}
      <ReadStale read={read} />
      <ul className="rows">
        <li>
          <span>{t('mowl.status')}</span>
          <span data-testid="spotify-status">{t(statusKey(status.status))}</span>
        </li>
        {lastError !== null ? (
          <li>
            <span>{t('mowl.lastProblem')}</span>
            <span className="muted" data-testid="spotify-last-error">
              {lastError}
            </span>
          </li>
        ) : null}
      </ul>
      {!connected || changing || confirmSwitch ? (
        <SpotifyWizard
          status={status}
          confirmSwitch={confirmSwitch}
          changing={changing}
          busy={busy}
          onStart={start}
          onKeep={() => {
            setChanging(false)
          }}
        />
      ) : null}
      {connected && !changing && dialog === 'change' ? (
        <div className="notice" data-kind="warning" role="group" aria-label={t('spot.changeConfirm')}>
          <NoticeIcon kind="warning" />
          <p>{t('spot.changeText')}</p>
          <p>{t('spot.changeAccount')}</p>
          <Details>
            <p className="m-0">{t('spot.changeDeleted')}</p>
          </Details>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="danger"
              type="button"
              onClick={() => {
                setDialog(null)
                setChanging(true)
              }}
            >
              {t('spot.continue')}
            </Button>
            <Button
              variant="secondary"
              type="button"
              onClick={() => {
                setDialog(null)
              }}
            >
              {t('spot.keepId')}
            </Button>
          </div>
        </div>
      ) : null}
      {dialog === 'disconnect' ? (
        <div className="notice" data-kind="warning" role="group" aria-label={t('spot.disconnectConfirm')}>
          <NoticeIcon kind="warning" />
          <p>{t('spot.disconnectText')}</p>
          <Details>
            <p className="m-0">{t('spot.disconnectDeleted')}</p>
            <p className="m-0">{t('spot.disconnectKept')}</p>
            <p className="m-0">{t('spot.disconnectRevoke')}</p>
          </Details>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="danger"
              type="button"
              disabled={busy}
              onClick={() => {
                disconnect()
              }}
            >
              {t('spot.disconnectYes')}
            </Button>
            <Button
              variant="secondary"
              type="button"
              onClick={() => {
                setDialog(null)
              }}
            >
              {t('mowl.keep')}
            </Button>
          </div>
        </div>
      ) : null}
      {status.status !== 'not_connected' && dialog === null ? (
        <div className="flex flex-wrap gap-2">
          {connected && !changing ? (
            <button
              className={secondary}
              type="button"
              disabled={busy}
              onClick={() => {
                setDialog('change')
              }}
            >
              {t('spot.changeId')}
            </button>
          ) : null}
          <button
            className={secondary}
            type="button"
            disabled={busy}
            onClick={() => {
              setDialog('disconnect')
            }}
          >
            {t('spot.disconnect')}
          </button>
        </div>
      ) : null}
      {connected ? (
        <section aria-labelledby={workingId} className="flex flex-col gap-3">
          <h3 id={workingId} className="m-0 font-display text-lg font-bold">
            {t('spot.workingTitle')}
          </h3>
          <p className="m-0">{t('spot.profileHint')}</p>
          <p className="m-0">{t('spot.profileSetting')}</p>
          <ConsentSwitch status={status} onChanged={reload} />
        </section>
      ) : null}
      {connected && !changing && !confirmSwitch && dialog === null ? (
        <SpotifyPreview
          status={status}
          busy={busy}
          onEnable={(clientId) => {
            // The same account and app: a re-consent never carries an account-change confirmation.
            start(clientId, true, false)
          }}
        />
      ) : null}
    </div>
  )
}
