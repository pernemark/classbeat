import { describe, expect, it } from 'vitest'
import { createError } from '../components/newclass/createError'
import { t } from '../i18n/t'
import { ApiError } from './client'
import { saveReasonText } from './saveMessages'
import { approveRefusal, startError } from './songMessages'
import { swedebeatError } from './swedebeatMatch'

// A 503 `busy` is the server's own wait for the user's other writes, not the limit of running jobs
// that a 409 `busy` tells of (#1688): every refusal text says so.

const busy = () => new ApiError(503, 'busy', 2, undefined)
const SENTENCE = 'The server is busy. Try again in a few seconds.'

describe('a 503 busy', () => {
  it.each([
    ['save', () => saveReasonText(busy())],
    ['approve', () => approveRefusal(busy()).text],
    ['start', () => startError(busy())],
    ['new class', () => createError(t, busy())],
    ['swedebeat', () => swedebeatError(busy())],
  ])('is the server’s own to %s', (_name, text) => {
    expect(text()).toBe(SENTENCE)
  })

  it('leaves the job limit’s 409 its own sentence', () => {
    const limit = new ApiError(409, 'busy', null, undefined)
    expect(saveReasonText(limit)).not.toBe(SENTENCE)
    expect(swedebeatError(limit)).not.toBe(SENTENCE)
  })
})
