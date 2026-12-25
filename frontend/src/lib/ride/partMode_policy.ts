// What the controls under the ride do for this class now (ADR 0042 section 4, ADR 0043 section 4). Pure.

/** Why the controls are not there, in words of their own (`part.off.*`). */
export type NoControls =
  | 'busy' // a job of the class is open, or a save of it is about to start
  | 'unread' // the class could not be read after a press
  | 'soundless'
  | 'running'
  | 'older' // a Spotify draft with no map to check an edit against
  | 'music_changed'
  | 'mix_not_applied'
  | 'other'

export type PartMode =
  | { kind: 'none' }
  /** The draft is edited: one press, one revision. */
  | { kind: 'edit' }
  /** The presses write in the message box. */
  | { kind: 'wish' }
  | { kind: 'off'; why: NoControls }

export interface ModeInput {
  /** The page shows the class as it is now, not an older version. */
  current: boolean
  /** The current version is a sketch, or a song list waits for the approval. */
  beforeApproval: boolean
  /** A job is open, or its save is being confirmed or started. */
  busy: boolean
  running: boolean
  soundless: boolean
  /** The server's answer about direct edits (`GET /overlay`): not read yet, not to be read after a press, ready, or its reason for no. */
  edits: 'unread' | 'failed' | 'ready' | { reason: string }
}

const REASONS: Record<string, NoControls> = {
  edit_unavailable: 'older',
  map_too_large: 'older',
  music_changed: 'music_changed',
  mix_not_applied: 'mix_not_applied',
}

export function partMode(p: ModeInput): PartMode {
  if (!p.current) return { kind: 'none' }
  if (p.beforeApproval) return { kind: 'wish' }
  if (p.running) return { kind: 'off', why: 'running' }
  if (p.soundless) return { kind: 'off', why: 'soundless' }
  if (p.busy) return { kind: 'off', why: 'busy' }
  if (p.edits === 'unread') return { kind: 'none' }
  if (p.edits === 'failed') return { kind: 'off', why: 'unread' }
  return p.edits === 'ready' ? { kind: 'edit' } : { kind: 'off', why: REASONS[p.edits.reason] ?? 'other' }
}
