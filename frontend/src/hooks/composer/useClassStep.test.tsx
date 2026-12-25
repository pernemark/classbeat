import { fireEvent, render, renderHook, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ClassSummary } from '../../api/classes'
import { StepAction } from '../../components/composer/StepAction'
import { useClassStep } from './useClassStep'

type Input = Parameters<typeof useClassStep>[0]

// The button opens a confirmation and never writes; after an update that was "done anyway" it must be the overwrite one.
function draft(save: object) {
  const setMode = vi.fn()
  const start = vi.fn()
  const input = {
    summary: { currentRevisionId: 'r1', songs: { jobId: null } } as unknown as ClassSummary,
    chip: 'draft',
    currentOrigin: 'revise_draft',
    list: null,
    listUnread: false,
    flag: 'on',
    stored: { messages: [], failure: null, known: true, sending: false, unsure: false },
    running: false,
    readFailed: false,
    behind: false,
    actions: { asked: null, late: false, onApprove: vi.fn(), clearApprove: vi.fn() },
    save: { mode: null, canWrite: true, hasSaved: false, showUpdate: false, savedId: 'w1', updateOverwrites: false, setMode, start, ...save },
  } as unknown as Input
  const { result } = renderHook(() => useClassStep(input))
  return { press: result.current.press, setMode, start }
}

describe('pressing the next step of a draft', () => {
  it.each([
    ['save', {}],
    ['update', { hasSaved: true, showUpdate: true }],
    ['overwrite', { hasSaved: true, showUpdate: true, updateOverwrites: true }],
  ])('opens the %s confirmation and starts nothing', (mode, save) => {
    const { press, setMode, start } = draft(save)
    press()
    expect(setMode.mock.calls).toEqual([[mode]])
    expect(start).not.toHaveBeenCalled()
  })

  it('does nothing while it waits', () => {
    const { press, setMode } = draft({ canWrite: false })
    press()
    expect(setMode).not.toHaveBeenCalled()
  })
})

it.each([
  ['the class was read since the last change', { behind: false, readFailed: false }, null],
  ['it was not read since a change', { behind: true, readFailed: false }, 'rereading'],
  ['its newest read failed, though this page changed nothing', { behind: false, readFailed: true }, 'rereading'],
])('an approval when %s', (_, read, wait) => {
  const input = {
    summary: { currentRevisionId: 'r1', songs: { jobId: 'j1' } } as unknown as ClassSummary,
    chip: 'ready',
    currentOrigin: 'sketch',
    list: { id: 'l1', status: 'waiting', jobId: 'j1', contentHash: 'h1' },
    listUnread: false,
    flag: 'on',
    stored: { messages: [], failure: null, known: true, sending: false, unsure: false },
    running: false,
    actions: { asked: null, late: false, onApprove: vi.fn(), clearApprove: vi.fn() },
    save: { mode: null, canWrite: false, hasSaved: false, showUpdate: false, savedId: null },
    ...read,
  } as unknown as Input
  const { result } = renderHook(() => useClassStep(input))
  expect(result.current.step).toEqual({ kind: 'approve', wait })
  expect(result.current.reread).toBe(read.readFailed ? 'failed' : null)
})

it('says "Update again" after an update that was undecided', () => {
  const press = vi.fn()
  render(<StepAction step={{ kind: 'update', wait: null }} again onPress={press} onRetryCheck={vi.fn()} reread={null} read={{ failure: null, reading: false, retry: vi.fn() }} error={null} buttonRef={null} />)
  fireEvent.click(screen.getByRole('button', { name: 'Update again' }))
  expect(press).toHaveBeenCalledTimes(1)
})
