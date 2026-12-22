import { describe, expect, it } from 'vitest'
import { pillMove, samePill, type PillBox } from './pill-move'

const box = (left: number, top = 4, right = 100): PillBox => ({ left, right, top, height: 44 })

describe('pillMove', () => {
  it('jumps on first placement', () => {
    expect(pillMove(null, box(4), true)).toBe('jump')
  })

  it('glides towards the newly selected option on the same row', () => {
    expect(pillMove(box(4), box(100), true)).toBe('right')
    expect(pillMove(box(100), box(4), true)).toBe('left')
    expect(pillMove(box(4, 4), box(100, 4.5), true)).toBe('right')
  })

  it('jumps to another row', () => {
    expect(pillMove(box(4, 4), box(100, 52), true)).toBe('jump')
    expect(pillMove(box(100, 52), box(4, 4), true)).toBe('jump')
  })

  it('jumps when only the layout changed', () => {
    expect(pillMove(box(4), box(100), false)).toBe('jump')
  })

  it('has nothing to glide over when the left edge stays', () => {
    expect(pillMove(box(4, 4, 100), box(4, 4, 20), true)).toBe('jump')
  })
})

describe('samePill', () => {
  it('compares every edge', () => {
    expect(samePill(box(4), box(4))).toBe(true)
    expect(samePill(box(4), box(4, 4, 99))).toBe(false)
    expect(samePill(box(4), box(4, 52))).toBe(false)
  })
})
