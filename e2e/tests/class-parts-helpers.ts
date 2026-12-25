import type { Page } from '@playwright/test'
import { CLASS_ID, CONTENT, cannedClass } from './class-page-bar-helpers'

// The canned class of class-page-bar-helpers.ts with a draft that takes edits (issue #1661): the browser
// answers as `classes/user_edit.py` does, one revision for each edit and only on the current one.

interface Interval {
  sec: number
  zone: number
  standing: boolean
}
type Step = { op: 'drag'; block: number; delta_sec: number } | { op: 'set'; block: number; field: 'zone' | 'standing'; value: never }
type Edit = Step | { op: 'steps'; steps: Step[] } | { op: 'duration'; total_sec: number }

const id = (n: number) => `a000000${String(n)}-1111-4111-8111-111111111111`
const blocksOf = (content: typeof CONTENT): Interval[] => content.segments.flatMap((s) => s.intervals)

export interface EditedClass {
  /** Every write the page sent, in order. */
  writes: { path: string; body: unknown }[]
  revisions: { content: typeof CONTENT; parent: number | null }[]
  current: number
  /** The next edits are refused with this reason. */
  refuse: string | null
}

export async function editableClass(page: Page, { composer = false, saved = false, segments = CONTENT.segments } = {}): Promise<EditedClass> {
  await cannedClass(page, { composer })
  const state: EditedClass = { writes: [], revisions: [{ content: { ...CONTENT, segments }, parent: null }], current: 0, refuse: null }
  const base = `/api/classes/${CLASS_ID}`
  const content = () => state.revisions[state.current]!.content
  const row = (n: number) => ({
    id: id(n), number: n + 1, parent_id: null, parent_number: null, origin: n === 0 ? 'design_with_songs' : 'user_edit', created_at: '2026-12-22T10:00:00Z',
    is_current: n === state.current, summary: { segments: 8, intervals: 16, total_sec: 2400 }, cost_micros: 0,
  })
  const summary = () => ({
    id: CLASS_ID, title: CONTENT.name, created_at: '2026-12-22T10:00:00Z', updated_at: '2026-12-22T10:00:00Z',
    current_revision_id: id(state.current), current_revision_number: state.current + 1, revision_count: state.revisions.length,
    saved: saved
      ? { count: 1, latest_revision_number: 1, latest_saved_at: '2026-12-22T10:00:00Z', latest_up_to_date: state.current === 0, latest_saved_workout_id: 'w1' }
      : { count: 0, latest_revision_number: null, latest_saved_at: null, latest_up_to_date: null },
    profile: blocksOf(content()).map((i) => [i.zone, i.sec]), sport: 'cycling', spotify: true, composer, can_change: true, open_job_id: null, open_job: null,
  })
  const refused = (reason: string) => ({ status: 409, json: { detail: { reason, current_revision_id: id(state.current) } } })
  const edit = (body: { base_revision_id: string; edit: Edit }) => {
    if (state.refuse !== null) return refused(state.refuse)
    if (body.base_revision_id !== id(state.current)) return refused('stale_revision')
    const next = structuredClone(content())
    const blocks = blocksOf(next)
    if (body.edit.op === 'duration') blocks.at(-1)!.sec += body.edit.total_sec - blocks.reduce((sum, b) => sum + b.sec, 0)
    else {
      for (const step of body.edit.op === 'steps' ? body.edit.steps : [body.edit]) {
        if (step.op === 'drag') {
          blocks[step.block]!.sec += step.delta_sec
          blocks[step.block + 1]!.sec -= step.delta_sec
        } else blocks[step.block]![step.field] = step.value
      }
    }
    state.revisions.push({ content: next, parent: state.current })
    state.current = state.revisions.length - 1
    return { json: { revision_id: id(state.current), number: state.current + 1, content_hash: 'ab', records: [], unapplied: [], orphaned: [], hints: [] } }
  }
  const pick = (body: { revision_id: string; expected_current_id: string }) => {
    if (body.expected_current_id !== id(state.current)) return refused('stale_revision')
    state.current = state.revisions.findIndex((_, n) => id(n) === body.revision_id)
    return { json: summary() }
  }
  await page.route(
    (url) => url.pathname === base || new RegExp(`^${base}/(revisions(/a000.*)?|overlay|edits|current)$`).test(url.pathname),
    async (route) => {
      const { pathname } = new URL(route.request().url())
      if (route.request().method() === 'POST') {
        const body: unknown = route.request().postDataJSON()
        state.writes.push({ path: pathname.slice(base.length), body })
        await route.fulfill(pathname.endsWith('/edits') ? edit(body as never) : pick(body as never))
        return
      }
      const { parent } = state.revisions[state.current]!
      const n = state.revisions.findIndex((_, i) => pathname.endsWith(id(i)))
      const answer =
        pathname === base ? summary()
        : pathname.endsWith('/overlay') ? { revision_id: id(state.current), records: [], unapplied: [], orphaned: [], undo: parent === null ? null : { revision_id: id(parent), content_hash: 'cd' }, redo: null }
        : n >= 0 ? { ...row(n), kind: 'draft', content: state.revisions[n]!.content, unknown_bpm: [], provenance: { origin: row(n).origin } }
        : { revisions: state.revisions.map((_, i) => row(i)) }
      await route.fulfill({ json: answer })
    },
  )
  return state
}
