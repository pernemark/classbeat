import { CLASS_PATH, CONTENT, classBody, summaryBody } from './classFixtures'
import { json, type Handler } from './fakeApi'
import { SESSION_ROUTES } from './jobFixtures'

// A class with an editable draft, as the server keeps it: every edit is checked against its base and
// stored as one revision, or refused whole (`classes/user_edit.py`, `design/workout_edit_policy.py`).

type Content = typeof CONTENT
type Step = { op: 'drag'; block: number; delta_sec: number } | { op: 'set'; block: number; field: string; value: unknown }
type Edit = Step | { op: 'steps'; steps: Step[] } | { op: 'duration'; total_sec: number }

export const EDITS = `${CLASS_PATH}/edits`
export const CURRENT = `${CLASS_PATH}/current`
export const idOf = (n: number) => `a000000${String(n)}-1111-4111-8111-111111111111`

function applied(content: Content, edit: Edit): Content {
  const out = structuredClone(content)
  const flat = out.segments.flatMap((s) => s.intervals) as Record<string, unknown>[]
  const add = (at: number, sec: number) => {
    const block = flat[at]
    if (block !== undefined) block['sec'] = (block['sec'] as number) + sec
  }
  if (edit.op === 'duration') {
    add(flat.length - 1, edit.total_sec - flat.reduce((sum, b) => sum + (b['sec'] as number), 0))
    return out
  }
  for (const step of edit.op === 'steps' ? edit.steps : [edit]) {
    if (step.op === 'drag') {
      add(step.block, step.delta_sec)
      add(step.block + 1, -step.delta_sec)
    } else Object.assign(flat[step.block] ?? {}, { [step.field]: step.value })
  }
  return out
}

export function draftServer(cls: Record<string, unknown> = {}, origin = 'design_draft') {
  const revisions = [{ content: CONTENT, parent: null as number | null, origin, editId: null as string | null }]
  const state = { current: 0, cls, records: [] as unknown[] }
  /** Stores the edit as the server does; its answer, or the refusal of a base that is not current. */
  const store: Handler = (body) => {
    const { base_revision_id: base, edit, edit_id: editId = null } = body as { base_revision_id: string; edit: Edit; edit_id?: string }
    if (base !== idOf(state.current) || (editId !== null && revisions.some((r) => r.editId === editId))) return stale()
    revisions.push({ content: applied(revisions[state.current]!.content, edit), parent: state.current, origin: 'user_edit', editId })
    state.current = revisions.length - 1
    return json({ revision_id: idOf(state.current), number: state.current + 1, content_hash: 'ab', records: [], unapplied: [], orphaned: [], hints: [] })
  }
  const stale = () => json({ detail: { reason: 'stale_revision', current_revision_id: idOf(state.current) } }, 409)
  const row = (n: number) => summaryBody(idOf(n), n + 1, { origin: revisions[n]!.origin, is_current: n === state.current, parent_id: null, parent_number: null })
  const pick: Handler = (body) => {
    const { revision_id: id, expected_current_id: expected } = body as Record<string, string>
    if (expected !== idOf(state.current)) return stale()
    state.current = revisions.findIndex((_, n) => idOf(n) === id)
    return summary()
  }
  const summary = () => classBody({ spotify: true, can_change: true, current_revision_id: idOf(state.current), current_revision_number: state.current + 1, revision_count: revisions.length, ...state.cls })
  const step = (n: number | null) => (n === null ? null : { revision_id: idOf(n), content_hash: 'cd' })
  const routes: Record<string, Handler | object> = {
    ...SESSION_ROUTES,
    [`GET ${CLASS_PATH}`]: summary,
    [`GET ${CLASS_PATH}/revisions`]: () => ({ revisions: revisions.map((_, n) => row(n)) }),
    [`GET ${CLASS_PATH}/messages`]: { messages: [] },
    [`GET ${CLASS_PATH}/overlay`]: () => {
      const now = revisions[state.current]!
      return { revision_id: idOf(state.current), records: state.records, unapplied: [], orphaned: [], undo: now.origin === 'user_edit' ? step(now.parent) : null, redo: null }
    },
    [`POST ${EDITS}`]: store,
    [`POST ${CURRENT}`]: pick,
  }
  for (let n = 0; n < 10; n += 1) {
    routes[`GET ${CLASS_PATH}/revisions/${idOf(n)}`] = () => ({ ...row(n), kind: 'draft', content: revisions[n]!.content, unknown_bpm: [], provenance: { origin: revisions[n]!.origin, edit_id: revisions[n]!.editId } })
  }
  return { routes, state, revisions, store, stale, change: (edit: Edit) => store({ base_revision_id: idOf(state.current), edit }, new Headers()) }
}
