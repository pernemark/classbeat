import { describe, expect, it } from 'vitest'
import type { WorkspaceState } from './chip'
import { classStep, rereadOf, saysBlocked, wentThrough, type ClassStep, type StepInput } from './classStep_policy'

// Every state that offers, disables or hides approval or saving on the composer page (issue #1656, AC3).

const FLOW: StepInput['flow'] = { mode: null, hasSaved: false, showUpdate: false, canWrite: true, savedId: null }
const READY: StepInput = {
  chip: 'ready',
  currentOrigin: 'sketch',
  listWaits: true,
  listUnread: false,
  flag: 'on',
  sending: false,
  lost: null,
  checkFailed: false,
  messagePending: false,
  approvable: true,
  asked: null,
  behind: false,
  running: false,
  // The waiting job is the class's open job, so the save flow cannot write; approval does not ask it.
  flow: { ...FLOW, canWrite: false },
}
const DRAFT: StepInput = { ...READY, chip: 'draft', currentOrigin: 'design_with_songs', listWaits: false, flow: FLOW }
const CHANGED = { ...FLOW, hasSaved: true, showUpdate: true, savedId: 'w1' }
const NONE: ClassStep = { kind: 'none' }
const approve = (wait: Extract<ClassStep, { kind: 'approve' }>['wait']): ClassStep => ({ kind: 'approve', wait })

describe('the class’s next step', () => {
  it.each<[string, StepInput, ClassStep]>([
    ['a waiting list: Approve and save', READY, approve(null)],
    ['the composer is paused', { ...READY, flag: 'off', messagePending: null }, approve('paused')],
    ['paused after the messages were read', { ...READY, flag: 'off' }, approve('paused')],
    ['the plan lost the coverage: the list is approved as before', { ...READY, flag: 'uncovered' }, approve(null)],
    ['the coverage is lost and a message is pending: it is not sent now, so it holds nothing', { ...READY, flag: 'uncovered', messagePending: true }, approve(null)],
    ['the coverage is lost and a message is on its way', { ...READY, flag: 'uncovered', sending: true }, approve('sending')],
    ['the coverage is lost and the messages are not read yet', { ...READY, flag: 'uncovered', messagePending: null }, approve('checking')],
    ['the coverage is lost, a draft: Save', { ...DRAFT, flag: 'uncovered' }, { kind: 'save', wait: null }],
    ['the coverage is lost, a saved class that changed: Update', { ...DRAFT, flag: 'uncovered', flow: CHANGED }, { kind: 'update', wait: null }],
    ['the stored messages are not read yet', { ...READY, messagePending: null }, approve('checking')],
    ['the read of the stored messages failed', { ...READY, messagePending: null, checkFailed: true }, approve('checkFailed')],
    ['the composer flag could not be read', { ...READY, messagePending: null, flag: 'unknown' }, approve('checkFailed')],
    ['a later read failed, whatever earlier ones said', { ...READY, checkFailed: true }, approve('checkFailed')],
    ['a message is on its way', { ...READY, sending: true }, approve('sending')],
    ['a message is on its way while the reads fail', { ...READY, sending: true, checkFailed: true }, approve('sending')],
    ['a message was stored and the messages were not read since', { ...READY, messagePending: null }, approve('checking')],
    ['a message may be stored, and no read since has answered', { ...READY, lost: 'unsure', messagePending: null }, approve('unsure')],
    ['a message may be stored, and the read since failed', { ...READY, lost: 'unsure', messagePending: null, checkFailed: true }, approve('unsure')],
    ['a read since did not find the message', { ...READY, lost: 'notFound' }, approve('notFound')],
    ['it was not found, and a later read failed', { ...READY, lost: 'notFound', checkFailed: true }, approve('unsure')],
    ['it was not found, and another is pending', { ...READY, lost: 'notFound', messagePending: true }, approve('message')],
    ['the lost message is sent again', { ...READY, lost: null, sending: true }, approve('sending')],
    ['a message is pending', { ...READY, messagePending: true }, approve('message')],
    ['a swap of the list is on its way', { ...READY, asked: 'swapping' }, approve('swapping')],
    ['a swap replaced the list', { ...READY, asked: 'replaced' }, approve('replaced')],
    ['the approval is on its way', { ...READY, asked: 'approving' }, approve('approving')],
    ['the approval was accepted and the page still shows the list', { ...READY, asked: 'accepted' }, approve('accepted')],
    ['something may have changed the class since it was read', { ...READY, behind: true }, approve('rereading')],
    ['a job runs', { ...READY, running: true }, approve('running')],
    ['nothing names the job to approve', { ...READY, approvable: false }, approve('running')],
    ['the waiting list is not on the page yet', { ...READY, listWaits: false }, NONE],
    ['the waiting list could not be read', { ...DRAFT, chip: 'ready', currentOrigin: 'sketch', listUnread: true }, NONE],
    ['a draft whose waiting list could not be read', { ...DRAFT, listUnread: true }, NONE],
    ['a draft never saved: Save', DRAFT, { kind: 'save', wait: null }],
    ['the final songs differed: the ordinary Save', { ...DRAFT, currentOrigin: 'design_with_songs' }, { kind: 'save', wait: null }],
    ['a draft while a job is open', { ...DRAFT, flow: { ...FLOW, canWrite: false } }, { kind: 'save', wait: 'running' }],
    ['save_pending, or a save that runs', { ...DRAFT, chip: 'saving' }, NONE],
    ['save_pending on a saved class that changed', { ...DRAFT, chip: 'saving', flow: CHANGED }, NONE],
    ['the confirmation of a save is open', { ...DRAFT, flow: { ...FLOW, mode: 'save' } }, NONE],
    ['the confirmation of an update is open', { ...DRAFT, flow: { ...CHANGED, mode: 'update' } }, NONE],
    ['the confirmation of an overwrite is open', { ...DRAFT, flow: { ...CHANGED, mode: 'overwrite' } }, NONE],
    ['a saved class that changed: Update', { ...DRAFT, flow: CHANGED }, { kind: 'update', wait: null }],
    ['an update while a job is open', { ...DRAFT, flow: { ...CHANGED, canWrite: false } }, { kind: 'update', wait: 'running' }],
    ['a saved class with no program to update', { ...DRAFT, flow: { ...CHANGED, savedId: null } }, { kind: 'update', wait: 'noProgram' }],
    ['saved and up to date', { ...DRAFT, chip: 'saved', flow: { ...FLOW, hasSaved: true, savedId: 'w1' } }, NONE],
    ['no version yet', { ...DRAFT, chip: 'reading', currentOrigin: null }, NONE],
  ])('%s', (_, input, step) => {
    expect(classStep(input)).toEqual(step)
  })

  it.each<WorkspaceState>(['rough', 'expired', 'playlistNotCreated', 'creating', 'reading', 'saving'])('offers nothing for a sketch that is "%s"', (chip) => {
    expect(classStep({ ...READY, chip, flow: FLOW })).toEqual(NONE)
  })
})

describe('a class that waits for a connection or a press (ADR 0043 section 6)', () => {
  const SKETCH: StepInput = { ...READY, chip: 'rough', listWaits: false, flow: FLOW, ask: 'mowl' }
  it.each(['mowl', 'mowlForDesign', 'spotify', 'find', 'design'] as const)('%s is the one next step', (ask) => {
    expect(classStep({ ...SKETCH, ask })).toEqual({ kind: 'ask', ask, wait: null })
  })
  it.each<[string, Partial<StepInput>]>([
    ['a job runs', { running: true }],
    ['a message is on its way', { sending: true }],
    ['a message is pending', { messagePending: true }],
    ['the messages are not read yet', { messagePending: null }],
    ['the composer is paused', { flag: 'off' }],
    ['the composer flag could not be read', { flag: 'unknown' }],
    ['a list waits that could not be read', { listUnread: true }],
  ])('nothing is asked while %s: that comes first', (_, now) => {
    expect(classStep({ ...SKETCH, ...now })).toEqual(NONE)
  })
  it('is asked as before while the coverage is lost', () => {
    expect(classStep({ ...SKETCH, flag: 'uncovered' })).toEqual({ kind: 'ask', ask: 'mowl', wait: null })
    expect(classStep({ ...SKETCH, flag: 'uncovered', messagePending: true })).toEqual({ kind: 'ask', ask: 'mowl', wait: null })
    expect(classStep({ ...SKETCH, flag: 'uncovered', messagePending: null })).toEqual(NONE)
  })
  it('gives way to an approval, whatever else is missing', () => {
    expect(classStep({ ...READY, ask: 'mowl' })).toEqual(approve(null))
    expect(classStep({ ...READY, ask: 'mowl', messagePending: true })).toEqual(approve('message'))
  })
})

describe('a step that waits for the page to read the class again', () => {
  // (step, the class could not be read, not read since the change, the change's own answer is late)
  it.each(['accepted', 'replaced', 'rereading'] as const)('%s: a failed read is said with a retry, and one that brought nothing new offers another', (wait) => {
    expect(rereadOf(approve(wait), false, true, false)).toBeNull()
    expect(rereadOf(approve(wait), true, true, false)).toBe('failed')
    expect(rereadOf(approve(wait), false, false, false)).toBe('offer')
  })

  it.each(['approving', 'swapping'] as const)('%s: offers a read when the answer is late', (wait) => {
    expect(rereadOf(approve(wait), false, false, false)).toBeNull()
    expect(rereadOf(approve(wait), false, false, true)).toBe('offer')
    expect(rereadOf(approve(wait), true, false, true)).toBe('failed')
  })

  it('says that a change went through only when it did', () => {
    const said = (['accepted', 'replaced', 'approving', 'swapping', 'rereading', null] as const).filter((wait) => wentThrough(approve(wait)))
    expect(said).toEqual(['accepted', 'replaced'])
  })

  it.each<ClassStep>([approve(null), approve('message'), approve('checkFailed'), NONE, { kind: 'save', wait: 'running' }])('leaves it to the top of the page otherwise', (step) => {
    expect(rereadOf(step, true, false, true)).toBeNull()
  })
})

it('says why no message can be sent only where the step has the same reason', () => {
  const said = (['message', 'paused', 'checkFailed', 'checking', 'sending', 'unsure', 'notFound', 'replaced', 'approving', 'accepted', 'running', null] as const).filter((wait) => saysBlocked(approve(wait)))
  expect(said).toEqual(['message', 'paused', 'checkFailed'])
  expect(saysBlocked(NONE)).toBe(false)
})
