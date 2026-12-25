import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useTyped } from './useTyped'

const held = (value: string) => {
  const hook = renderHook((props: { value: string }) => useTyped(props.value), { initialProps: { value } })
  return {
    text: () => hook.result.current.text,
    type: (text: string) => act(() => { hook.result.current.type(text) }),
    send: () => act(() => { hook.result.current.sent() }),
    draft: (next: string) => { hook.rerender({ value: next }) },
  }
}

describe('what an editor input holds when a new draft comes', () => {
  it('follows the draft while nothing was typed', () => {
    const input = held('22')
    input.draft('30')
    expect(input.text()).toBe('30')
  })

  it('keeps what was typed and not sent', () => {
    const input = held('22')
    input.type('45')
    input.draft('30')
    expect(input.text()).toBe('45')
  })

  it('takes the draft that what was sent made, but keeps what was typed after it', () => {
    const input = held('22')
    input.type('45')
    input.send()
    input.draft('45.5') // the server rounded it
    expect(input.text()).toBe('45.5')
    input.type('50')
    input.send()
    input.type('55')
    input.draft('50')
    expect(input.text()).toBe('55')
  })

  it('keeps what was sent while the draft is the same: with no answer it can be sent again', () => {
    const input = held('22')
    input.type('45')
    input.send()
    input.draft('22')
    expect(input.text()).toBe('45')
  })
})
