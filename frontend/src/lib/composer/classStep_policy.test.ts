import { describe, expect, it } from 'vitest'
import type { WorkspaceState } from './chip'
import { classStep, type ClassStep, type StepInput } from './classStep_policy'

// Every state that offers, disables or hides approval or saving on the composer page (issue #1656, AC3).

const FLOW: StepInput['flow'] = { mode: null, hasSaved: false, showUpdate: false, canWrite: true, savedId: null }
const READY: StepInput = {
  chip: 'ready',
  currentOrigin: 'sketch',
  listWaits: true,
  listUnread: false,
  paused: false,
  unchecked: false,
  messagePending: false,
  checkFailed: false,
  approvable: true,
  replaced: false,
  approving: false,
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
    ['the composer is paused', { ...READY, paused: true, messagePending: null }, approve('paused')],
    ['paused after the messages were read', { ...READY, paused: true }, approve('paused')],
    ['the stored messages are not read yet', { ...READY, messagePending: null }, approve('checking')],
    ['the read of the stored messages failed', { ...READY, messagePending: null, checkFailed: true }, approve('checkFailed')],
    ['the composer flag could not be read', { ...READY, messagePending: null, unchecked: true }, approve('checkFailed')],
    ['a later read failed: the earlier answer holds', { ...READY, checkFailed: true }, approve(null)],
    ['a message is pending', { ...READY, messagePending: true }, approve('message')],
    ['a swap replaced the list', { ...READY, replaced: true }, approve('replaced')],
    ['the approval is on its way or accepted', { ...READY, approving: true }, approve('approving')],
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
