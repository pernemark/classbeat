import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ClassSummary } from '../api/classes'
import { isFirstDesign } from '../lib/classDesign'
import { useArriving } from './useArriving'

const read = (currentRevisionId: string | null) => ({ currentRevisionId }) as ClassSummary

function page() {
  const hook = renderHook((summary: ClassSummary) => useArriving(summary), { initialProps: read(null) })
  const finish = (watched = true) => {
    act(() => {
      hook.result.current.expect(watched)
    })
  }
  return { ...hook, finish }
}

describe('useArriving', () => {
  it('names the version the next read brings after a watched design, until its chart takes it', () => {
    const { result, rerender, finish } = page()
    finish()
    expect(result.current.revisionId).toBeNull()
    rerender(read('v1'))
    expect(result.current.revisionId).toBe('v1')
    rerender(read('v1')) // read again: still waited for
    expect(result.current.revisionId).toBe('v1')
    act(() => {
      result.current.taken()
    })
    expect(result.current.revisionId).toBeNull()
  })

  it('waits for nothing when the design was not watched', () => {
    const { result, rerender, finish } = page()
    finish(false)
    rerender(read('v1'))
    expect(result.current.revisionId).toBeNull()
  })

  it('is over when the next read brings no version: a later first version is not it', () => {
    const { result, rerender, finish } = page()
    finish()
    rerender(read(null))
    rerender(read('v1'))
    expect(result.current.revisionId).toBeNull()
  })

  it('is over when another version takes over before its chart was up', () => {
    const { result, rerender, finish } = page()
    finish()
    rerender(read('v1'))
    rerender(read('v2'))
    expect(result.current.revisionId).toBeNull()
    rerender(read('v1'))
    expect(result.current.revisionId).toBeNull()
  })
})

describe('isFirstDesign', () => {
  it('takes a design and a design with songs, and no other job', () => {
    expect(['design_draft', 'design_with_songs'].map(isFirstDesign)).toEqual([true, true])
    expect(['revise_songs', 'revise_draft', 'interpret_request', 'studio_songs', 'refit_draft'].map(isFirstDesign)).toEqual([false, false, false, false, false])
  })
})
