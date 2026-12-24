import { describe, expect, it } from 'vitest'
import { NoAnswerError } from '../api/deadline'
import { failureOf, slowPollGate } from './readState'

describe('failureOf', () => {
  it('tells no answer from a failed read', () => {
    expect(failureOf(new NoAnswerError())).toBe('unanswered')
    expect(failureOf(new TypeError('offline'))).toBe('failed')
  })
})

describe('slowPollGate', () => {
  it('lets one unanswered poll pass after an answered one, never two in a row or a real failure', () => {
    const gate = slowPollGate()
    expect(gate.tolerate(new NoAnswerError())).toBe(false) // nothing is shown yet
    gate.answered()
    expect(gate.tolerate(new Error('500'))).toBe(false)
    expect(gate.tolerate(new NoAnswerError())).toBe(true)
    expect(gate.tolerate(new NoAnswerError())).toBe(false)
    gate.answered()
    expect(gate.tolerate(new NoAnswerError())).toBe(true)
  })
})
