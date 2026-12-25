import type { Page } from '@playwright/test'
import { CLASS_ID, HASH, cannedClass, interval } from './class-page-bar-helpers'

// The editor of a studio class answered by the browser itself, on top of `cannedClass`: for checks
// that need a real layout, not a real server. The flow on the real stack is editor.spec.ts.

export const EDITOR_URL = `/en/classes/${CLASS_ID}/edit`

/** The edits the page sent, in order. Each is refused, so the class stays as it is. */
export type SentEdits = { op: string; block: number; delta_sec: number }[]

/** Opens the editor of a class with one block and one song of each length, in seconds; the zones are 2 and 5 by turns unless given. */
export async function openEditor(page: Page, lengths: number[], zones: number[] = []): Promise<SentEdits> {
  const segments = [{ name: 'Ride', kind: 'main', intervals: lengths.map((sec, i) => interval(sec, zones[i] ?? (i % 2 === 0 ? 2 : 5))) }]
  await cannedClass(page, { composer: false, segments })
  const total = lengths.reduce((sum, sec) => sum + sec, 0)
  const base = `/api/classes/${CLASS_ID}`
  const sent: SentEdits = []
  const revision = 'a1111111-1111-4111-8111-111111111111'
  await page.route(`**${base}/overlay`, (route) =>
    route.fulfill({ json: { revision_id: revision, records: [], unapplied: [], orphaned: [], undo: null, redo: null } }),
  )
  await page.route(`**${base}/timeline`, (route) =>
    route.fulfill({
      json: {
        revision_id: revision, content_hash: HASH, duration_sec: total, workout_sec: total, is_plain: false, spec_digest: HASH,
        proposal_revision_id: 'f1111111-1111-4111-8111-111111111111', crossfades: [], intervals: [],
        tracks: lengths.map((sec, i) => {
          const from = lengths.slice(0, i).reduce((sum, one) => sum + one, 0)
          return {
            position: i, title: `Invented song ${String(i + 1)}`, artist: 'The Invented Band', bpm: 120, start_sec: 0, end_sec: sec, played_sec: sec, effective_sec: sec,
            mix_start_sec: from, mix_end_sec: from + sec, crossfade_in_sec: 0, crossfade_out_sec: 0, first_downbeat_sec: 0.5,
          }
        }),
      },
    }),
  )
  // No audio preview here: the first Play finds that out, and from then on a silent clock runs.
  await page.route(`**${base}/preview/sessions`, (route) => route.fulfill({ status: 404, json: { detail: { reason: 'not_found' } } }))
  await page.route(`**${base}/edits`, async (route) => {
    sent.push((route.request().postDataJSON() as { edit: SentEdits[number] }).edit)
    await route.fulfill({ status: 409, json: { detail: { reason: 'class_busy' } } })
  })
  await page.goto(EDITOR_URL)
  await page.getByTestId('editor-timeline').waitFor()
  return sent
}
