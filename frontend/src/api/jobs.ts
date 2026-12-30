import { ApiError, get, post, postListening } from './client'
import { PROVIDER_READ_TIMEOUT_MS, readAnswer, type Listener } from './deadline'
import { EndedStartError, keyedStart } from './keyedStart'
import { decodeSentence, type SentenceRef } from './sentences'
import { count, flag, list, object, optionalText, text } from './decode'
import { decodeDraftContent, decodeUnknownBpm, type DraftSummary } from './draftTypes'

export * from './draftTypes'

// Jobs (ADR 0005 section 2, backend/src/classbeat/jobs/routes.py) and the design_draft kind
// (ADR 0006 section 3). Server text is data: it is decoded into typed fields and rendered as text.

export type JobState =
  | 'queued'
  | 'running'
  | 'waiting_for_approval'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'expired'

const STATES: readonly string[] = [
  'queued',
  'running',
  'waiting_for_approval',
  'completed',
  'failed',
  'cancelled',
  'expired',
]

const TERMINAL_STATES: readonly string[] = ['completed', 'failed', 'cancelled', 'expired']

export interface Job {
  id: string
  /** `design_draft`, `design_with_songs`, ... ('' if the answer has none). */
  kind: string
  state: JobState
  stage: string | null
  /** '' for a `player_remove` job, which has no class (ADR 0034 section 5). */
  classId: string
  cancelRequested: boolean
  /** An ADR 0005 section 4 category, never an error text. */
  errorCategory: string | null
  /** The server's own plain sentence for the failure or wait (`error_message`); null when it has none. */
  errorMessage: string | null
  /** The same sentence as a catalogue code and its numbers; null when the server sent none. */
  sentence: SentenceRef | null
  /** The song list this job waits on (ADR 0008 section 5); null for other jobs. */
  approvalRevisionId: string | null
  /** When the wait for approval ends. */
  expiresAt: string | null
  /** Set once the user approved, whatever the job does afterwards. */
  approvedAt: string | null
}

export function isTerminal(state: string): boolean {
  return TERMINAL_STATES.includes(state)
}

/** Work is going on, or will: not over, and not waiting for the instructor. */
export function isWorking(job: Pick<Job, 'state'>): boolean {
  return job.state === 'queued' || job.state === 'running'
}

/**
 * A job a studio route started (`{job_id, kind, state}`: backend `StudioJobOut`), as a `Job`. The
 * jobs API's own answers name it `id`; both are read, so a page follows the job either way.
 */
export function decodeStartedJob(value: unknown): Job {
  const item = object(value, 'job')
  if (!('job_id' in item)) return decodeJob(item)
  const state = text(item, 'state')
  return {
    id: text(item, 'job_id'),
    kind: optionalText(item, 'kind') ?? '',
    state: STATES.includes(state) ? (state as JobState) : 'failed',
    stage: null,
    classId: '',
    cancelRequested: false,
    errorCategory: null,
    errorMessage: null,
    sentence: null,
    approvalRevisionId: null,
    expiresAt: null,
    approvedAt: null,
  }
}

export function decodeJob(value: unknown): Job {
  const item = object(value, 'job')
  const state = text(item, 'state')
  return {
    id: text(item, 'id'),
    kind: optionalText(item, 'kind') ?? '',
    state: STATES.includes(state) ? (state as JobState) : 'failed',
    stage: optionalText(item, 'stage'),
    classId: optionalText(item, 'class_id') ?? '',
    cancelRequested: flag(item, 'cancel_requested'),
    errorCategory: optionalText(item, 'error_category'),
    errorMessage: optionalText(item, 'error_message'),
    sentence: decodeSentence(item, 'sentence', 'sentence_params'),
    approvalRevisionId: optionalText(item, 'approval_revision_id'),
    expiresAt: optionalText(item, 'expires_at'),
    approvedAt: optionalText(item, 'approved_at'),
  }
}

/** The brief of the new-class form (backend `Brief`, ADR 0006 section 7). */
export interface Brief {
  /** Absent means cycling (ADR 0018 section 1). */
  sport?: 'cycling'
  length_min: number
  intensity: 'easy' | 'moderate' | 'hard'
  climbs: number
  sprints: number
  races: number
  ftp_test: 3 | 5 | 20 | null
  style: string
  text: string
  /** The values the instructor stated, by backend path (ADR 0029 section 4); left out when empty. */
  explicit?: ExplicitPath[]
}

/** The paths of `Brief.explicit` the Advanced form sends (backend `agent/brief.py` `EXPLICIT_PATH`). */
export type ExplicitPath = 'length_min' | 'climbs' | 'sprints' | 'races' | 'ftp_test'

/**
 * The brief of a running class (ADR 0018 section 1): no climbs, sprints, races or FTP test, which
 * the backend refuses for running. Always names its sport.
 */
export interface RunningBrief {
  sport: 'running'
  length_min: number
  intensity: 'easy' | 'moderate' | 'hard'
  style: string
  text: string
  explicit?: ExplicitPath[]
}

/** What `POST /api/jobs` takes for `design_draft`: a new class by title, or an existing one. */
export type DesignMusic =
  | { source: 'mowl_spotify_playlist'; spotify_playlist_id: string }
  | { source: 'mowl_swedebeat_mix'; mix_id: string }
  /** A soundless class (ADR 0007 amendment 2026-11-03): no music, no playlist, cycling only. */
  | { source: 'none' }

export interface DesignInput {
  title?: string
  class_id?: string
  brief: Brief | RunningBrief
  music: DesignMusic
  mowl_connection_id: string
}

/** For `keyedStart`: a job that is over was not made by this press. */
export function notEnded(job: Job): void {
  if (isTerminal(job.state)) throw new EndedStartError(job.classId || null, job.state === 'completed')
}

/** Starts a job. Only ever repeat it with the same key (`hooks/useStart.ts`): the server starts one job per key. */
export function startJob(kind: string, input: object, key: string, listener: Listener): Promise<Job> {
  return keyedStart('/api/jobs', { body: { kind, input }, key }, listener, decodeJob, notEnded)
}

export function createDesignJob(input: DesignInput, idempotencyKey: string, listener: Listener): Promise<Job> {
  return startJob('design_draft', input, idempotencyKey, listener)
}

export async function getJob(id: string, signal?: AbortSignal): Promise<Job> {
  return decodeJob(await get(`/api/jobs/${encodeURIComponent(id)}`, signal))
}

/** Ends the job whatever it is doing: a list that waits for approval is thrown away. */
export async function cancelJob(id: string, listener: Listener): Promise<Job> {
  return readAnswer(await postListening(`/api/jobs/${encodeURIComponent(id)}/cancel`, {}, listener), decodeJob)
}

/**
 * Stops the job's work and never throws its result away (ADR 0005 section 2, `only_while_working`): a job
 * that waits for approval, or is over, is refused with 409 and stays as it is. So one that is lost, late or
 * sent again can only stop work that is still going on. Send it through `useStopJob`.
 */
export async function stopJob(id: string, listener: Listener): Promise<Job> {
  return readAnswer(await postListening(`/api/jobs/${encodeURIComponent(id)}/cancel`, { only_while_working: true }, listener), decodeJob)
}

// The draft summary: GET /api/jobs/{id}/revision answers the stored WorkoutDraft and the tracks
// MOWL had no BPM for. Only what the answer holds is decoded; nothing is computed or added.

export async function getDraftSummary(id: string): Promise<DraftSummary> {
  const body = object(await get(`/api/jobs/${encodeURIComponent(id)}/revision`), 'revision')
  return {
    number: count(body, 'number'),
    ...decodeDraftContent(body.content),
    unknownBpm: decodeUnknownBpm(body),
  }
}

/** What `POST /api/jobs` takes for `revise_draft` (ADR 0007 section 3). */
export interface ReviseInput {
  class_id: string
  base_revision_id: string
  request: string
  mowl_connection_id: string
}

export async function createReviseJob(input: ReviseInput, idempotencyKey: string): Promise<Job> {
  const body = { kind: 'revise_draft', input }
  return decodeJob(await post('/api/jobs', body, { 'Idempotency-Key': idempotencyKey }))
}

/** What `POST /api/jobs` takes for `refit_draft` (ADR 0007 amendment "beat-one corrections"). */
export interface RefitInput {
  class_id: string
  base_revision_id: string
  mowl_connection_id: string
}

export async function createRefitJob(input: RefitInput, idempotencyKey: string): Promise<Job> {
  const body = { kind: 'refit_draft', input }
  return decodeJob(await post('/api/jobs', body, { 'Idempotency-Key': idempotencyKey }))
}

// The user's Spotify playlists as MOWL lists them (backend/src/classbeat/design/routes.py).

export interface Playlist {
  spotifyPlaylistId: string
  name: string
}

export async function getMowlPlaylists(signal?: AbortSignal): Promise<Playlist[]> {
  const body = object(await get('/api/music/mowl-playlists', signal, PROVIDER_READ_TIMEOUT_MS), 'playlists')
  return list(body, 'playlists').map((entry) => {
    const item = object(entry, 'playlist')
    return { spotifyPlaylistId: text(item, 'spotify_playlist_id'), name: text(item, 'name') }
  })
}

/**
 * The covers of the user's own Spotify playlists, by Spotify playlist id, for the New class
 * picker (ADR 0013 section 9, amendment of 2026-11-03, #537). A malformed answer throws (the
 * picker then shows initials); `CoverArt` checks each URL again before it is shown.
 */
export async function getPlaylistCovers(signal?: AbortSignal): Promise<Map<string, string>> {
  const body = object(await get('/api/music/playlist-covers', signal, PROVIDER_READ_TIMEOUT_MS), 'covers')
  const covers = new Map<string, string>()
  for (const entry of list(body, 'covers')) {
    const item = object(entry, 'cover')
    covers.set(text(item, 'spotify_playlist_id'), text(item, 'cover'))
  }
  return covers
}

// External operations (ADR 0005 section 7): the undecided attach and the user's two actions.

export interface Operation {
  id: string
  /** `mowl_attach_playlist`, `mowl_save_workout`, `mowl_update_workout`, ... ('' if absent). */
  kind: string
  /** `pending`, `succeeded`, `failed` or `uncertain`. */
  state: string
  resolvedBy: string | null
  /** The class a save or update belongs to (ADR 0007 section 12). */
  classId: string | null
  /**
   * While a call of a multi-request write may still be running, the time before which Check
   * again and Do it anyway are refused (`call_may_be_running`); null: actionable now.
   */
  actionableAt: string | null
}

function decodeOperation(value: unknown): Operation {
  const item = object(value, 'operation')
  return {
    id: text(item, 'id'),
    kind: optionalText(item, 'kind') ?? '',
    state: text(item, 'state'),
    resolvedBy: optionalText(item, 'resolved_by'),
    classId: optionalText(item, 'class_id'),
    actionableAt: optionalText(item, 'actionable_at'),
  }
}

/** The undecided operations of one job, or of the whole account without `jobId`. */
export async function listUncertainOperations(jobId?: string): Promise<Operation[]> {
  const path =
    jobId === undefined
      ? '/api/external-operations'
      : `/api/external-operations?job_id=${encodeURIComponent(jobId)}`
  return list(object(await get(path), 'operations'), 'operations').map(decodeOperation)
}

const operationPath = (id: string) => `/api/external-operations/${encodeURIComponent(id)}`

/** One operation, decided or not; `null` when it is not there any more. */
export async function getOperation(id: string): Promise<Operation | null> {
  try {
    return decodeOperation(await get(operationPath(id)))
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null
    throw error
  }
}

export async function checkAgain(id: string, listener: Listener): Promise<Operation> {
  return readAnswer(await postListening(`${operationPath(id)}/check-again`, {}, listener), decodeOperation)
}

export async function doItAnyway(id: string, listener: Listener): Promise<Operation> {
  return readAnswer(await postListening(`${operationPath(id)}/do-it-anyway`, {}, listener), decodeOperation)
}
