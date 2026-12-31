import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isFaintZone } from '../components/classes/zoneClasses'

// #1658: the ink outline of a ride has at least 3:1 against the ground and against what it stands
// next to. In the dark the ink is as light as the yellow zone, so a casing of ground lies between.
const css = readFileSync(join(import.meta.dirname, 'tokens.css'), 'utf8')

function block(selector: string): string {
  const start = css.indexOf(selector + ' {')
  expect(start, selector).toBeGreaterThanOrEqual(0)
  return css.slice(start, css.indexOf('}', start))
}

function declared(text: string): Record<string, string> {
  return Object.fromEntries([...text.matchAll(/--cb-([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1] as string, m[2] as string]))
}

const dark = declared(block(':root'))
const light = { ...dark, ...declared(block(":root[data-theme='light']")) }
const system = { ...dark, ...declared(block("  :root[data-theme='system']")) }

function resolve(theme: Record<string, string>, name: string): string {
  const value = theme[name] ?? ''
  const alias = /^var\(--cb-([a-z0-9-]+)\)$/.exec(value)?.[1]
  return alias === undefined ? value : resolve(theme, alias)
}

function luminance(hex: string): number {
  expect(hex).toMatch(/^#[0-9a-f]{6}$/)
  const channel = (i: number) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2)
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

describe.each([
  ['dark', dark],
  ['light', light],
  ['system, light device', system],
])('the ride outline, %s', (_name, theme) => {
  const ink = resolve(theme, 'ride-ink')
  const casing = resolve(theme, 'ride-casing')

  // A very short part has no ink down its sides on a narrow plot: its colour, or a hairline of ink,
  // carries the side against the ground.
  it.each([1, 2, 3, 4, 5, 6, 7])('gives the bare side of a zone %i part 3:1 against the ground', (zone) => {
    const hair = resolve(theme, 'ride-hair')
    const side = hair !== 'transparent' && isFaintZone(zone) ? hair : resolve(theme, `zone-${String(zone)}`)
    expect(contrast(side, resolve(theme, 'ride-ground'))).toBeGreaterThanOrEqual(3)
  })

  it('has 3:1 against the ground', () => {
    expect(contrast(ink, resolve(theme, 'ride-ground'))).toBeGreaterThanOrEqual(3)
  })

  it.each([1, 2, 3, 4, 5, 6, 7])('has 3:1 against what lies beside it over zone %i', (zone) => {
    // With a casing the ink's neighbour is the casing on both sides; without one it is the zone.
    const beside = casing === 'transparent' ? resolve(theme, `zone-${String(zone)}`) : casing
    expect(contrast(ink, beside)).toBeGreaterThanOrEqual(3)
  })
})

it('draws a hairline for exactly the zones that are faint on the light ground', () => {
  const ground = resolve(light, 'ride-ground')
  for (let zone = 1; zone <= 7; zone++) {
    expect(isFaintZone(zone), `zone ${String(zone)}`).toBe(contrast(resolve(light, `zone-${String(zone)}`), ground) < 3)
  }
})

// The song strip fills every other song with the grid's grey, which is too dark for muted text (4.29:1).
describe('the text of the song strip', () => {
  const strip = readFileSync(join(import.meta.dirname, '../components/classes/SongStrip.tsx'), 'utf8')

  it('is ink only', () => {
    expect(new Set(strip.match(/\btext-(?!ellipsis)[a-z][a-z-]*/g))).toEqual(new Set(['text-ride-ink']))
  })

  it.each([['dark', dark], ['light', light], ['system, light device', system]])('has 4.5:1 on both fills, %s', (_name, theme) => {
    const fills = [...new Set(strip.match(/\bbg-[a-z-]+/g))].map((name) => name.slice('bg-'.length))
    expect(fills.sort()).toEqual(['ride-grid', 'ride-ground'])
    for (const fill of fills) expect(contrast(resolve(theme, 'ride-ink'), resolve(theme, fill))).toBeGreaterThanOrEqual(4.5)
  })
})

// The editor's song lane turns the hovered or focused song over (`EditorTimeline`): ground text on the
// label's grey, filled whole.
describe.each([['dark', dark], ['light', light], ['system, light device', system]])('a number on the song lane, %s', (_name, theme) => {
  it('has 4.5:1 on the focused song', () => {
    expect(contrast(resolve(theme, 'ride-ground'), resolve(theme, 'ride-label'))).toBeGreaterThanOrEqual(4.5)
  })
})


// The Spotify draft's playback band lies over the song boxes and their hatched overlaps; the titles stand above it.
describe.each([['dark', dark], ['light', light], ['system, light device', system]])('a song title under the playback band, %s', (_name, theme) => {
  const timeline = readFileSync(join(import.meta.dirname, '../components/editor/spotify/SpotifyTimeline.tsx'), 'utf8')
  const shares = [...timeline.matchAll(/bg-meter\/(\d+)/g)].map((m) => Number(m[1]) / 100)
  const mix = (over: string, under: string, share: number) =>
    `#${[1, 3, 5].map((i) => Math.round(parseInt(over.slice(i, i + 2), 16) * share + parseInt(under.slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, '0')).join('')}`

  // The darkest thing behind a letter is the band on a line of the hatching.
  it('has 4.5:1 on the band over the hatching', () => {
    expect(shares).toHaveLength(2)
    for (const share of shares) expect(contrast(resolve(theme, 'text'), mix(resolve(theme, 'meter'), resolve(theme, 'line'), share))).toBeGreaterThanOrEqual(4.5)
  })

  it('has its titles above the band and lets a press through them', () => {
    expect(timeline).toContain('<span className="pointer-events-none relative z-10">')
  })
})
