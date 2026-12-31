import { listening } from './client'
import type { Listener } from './deadline'

// The answer to the composer's music question (ADR 0038 amendment of 2026-11-24, #1495):
// `PUT /api/classes/{id}/music`. It stores the answer on the class; it makes no Spotify, MOWL or model
// call, starts no job and costs no credit. 409 `music_fixed` once the song search started for the
// sketch, 409 `feature_off` with the composer switch off.

export type MusicAnswer =
  | { choice: 'pick' }
  | { choice: 'later' }
  | { choice: 'describe'; note: string }
  | { choice: 'playlists'; playlistIds: readonly string[] }

/** The request body: playlists go as `spotify_playlist` sources, never more than the server's five. */
export function musicAnswerBody(answer: MusicAnswer): Record<string, unknown> {
  if (answer.choice === 'describe') return { choice: 'describe', note: answer.note.trim() }
  if (answer.choice === 'playlists') {
    return { choice: 'playlists', playlists: answer.playlistIds.map((id) => ({ kind: 'spotify_playlist', id })) }
  }
  return { choice: answer.choice }
}

/**
 * The last one to arrive is the answer, so another is sent only when an earlier one cannot arrive any more. Not so
 * after "Decide later": the class looks the same before and after it, so a late one is taken for done at once. When
 * it still arrives after another answer, and before the search has started, the question is only asked again.
 */
export async function putMusicAnswer(classId: string, answer: MusicAnswer, listener: Listener): Promise<void> {
  await listening('PUT', `/api/classes/${encodeURIComponent(classId)}/music`, listener, { body: musicAnswerBody(answer) })
}
