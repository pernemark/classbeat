import { describe, expect, it } from 'vitest'
import { NUMBER_PX, VIEW_W, songLane } from './geometry'

describe('songLane', () => {
  it('keeps the drawing\'s own size where it is not scaled down or not yet measured', () => {
    for (const width of [0, VIEW_W, 1200]) expect(songLane(width)).toEqual({ fontSize: NUMBER_PX, height: 26 })
  })

  it.each([288, 358, 480])('gives a number of at least 11 px on screen, inside its lane, at %i px', (width) => {
    const { fontSize, height } = songLane(width)
    expect((fontSize * width) / VIEW_W).toBeGreaterThanOrEqual(NUMBER_PX)
    expect(height - 3).toBeGreaterThanOrEqual(fontSize)
  })
})
