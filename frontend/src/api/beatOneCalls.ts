import { listening } from './client'
import { decodeBeatOne, type BeatOne } from './beatOneTypes'
import { readAnswer, type Listener } from './deadline'

// The beat-one calls of a class (ADR 0007 amendment): one module so `classes.ts` stays small. Every one sets
// a value or clears one, so a repeat changes nothing more (`classes/beat_one.py`), and answers the new view.
const base = (classId: string) => `/api/classes/${encodeURIComponent(classId)}/beat-one`

const clear = async (path: string, listener: Listener): Promise<BeatOne> =>
  readAnswer(await listening('DELETE', path, listener), decodeBeatOne)

/** Set one song's beat-one correction (-3 to 3, not 0) for the music of `revisionId`. */
export async function setBeatOne(classId: string, song: number, beats: number, revisionId: string, listener: Listener): Promise<BeatOne> {
  const body = { beats, revision_id: revisionId }
  return readAnswer(await listening('PUT', `${base(classId)}/${String(song)}`, listener, { body }), decodeBeatOne)
}

/** Clear one song's correction; idempotent. */
export function clearBeatOne(classId: string, song: number, revisionId: string, listener: Listener): Promise<BeatOne> {
  return clear(`${base(classId)}/${String(song)}?revision_id=${encodeURIComponent(revisionId)}`, listener)
}

/** Clear one correction of the class by its id (for earlier music, or a song not played). */
export function clearBeatOneRow(classId: string, rowId: string, listener: Listener): Promise<BeatOne> {
  return clear(`${base(classId)}/rows/${encodeURIComponent(rowId)}`, listener)
}

/** Clear every correction of the class. */
export function clearAllBeatOne(classId: string, listener: Listener): Promise<BeatOne> {
  return clear(base(classId), listener)
}
