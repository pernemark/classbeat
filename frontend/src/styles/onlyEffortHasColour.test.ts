import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { KEYWORDS } from '../test/cssColourNames'
import { withoutComments } from '../test/withoutComments'

// ADR 0043 section 2: only effort has colour. tokens.css is the one place a colour is written
// (tokens.test.ts), so this is an allowlist of what it may write: greys, the seven zones at their
// pinned values, and the sign-in providers' own marks. A new green or pink fails here, by any name.
const css = withoutComments('tokens.css', readFileSync(join(import.meta.dirname, 'tokens.css'), 'utf8'))

const ZONES: Record<string, string> = {
  'zone-1': '#8e99a8',
  'zone-2': '#3f9ce8',
  'zone-3': '#7dc05a',
  'zone-4': '#f9df4a',
  'zone-5': '#f0483c',
  'zone-6': '#f0483c',
  'zone-7': '#f0483c',
}

const PROVIDERS = [
  'google-bg google-line google-text google-blue google-red google-yellow google-green',
  'microsoft-bg microsoft-text microsoft-red microsoft-green microsoft-blue microsoft-yellow',
]
  .join(' ')
  .split(' ')

/** How far apart red, green and blue may lie in a grey (the warm greys of ADR 0043 reach 5). */
const GREY = 6

// A name of a colour as a whole word, but `white`, `black` and the greys.
const NAMED = new RegExp(String.raw`(?<![\w-])(?:${KEYWORDS.filter((name) => !/^(?:white|black|(?:dark|dim|light)?gr[ae]y)$/.test(name)).join('|')})(?![\w-])`, 'gi')

const isGrey = (channels: number[]): boolean => Math.max(...channels) - Math.min(...channels) <= GREY

/** The colours a value writes that are neither grey nor nothing: hex, rgb(), any other colour form. */
function coloured(value: string): string[] {
  const hex = [...value.matchAll(/#([0-9a-f]{3,8})\b/gi)].filter(([, digits = '']) => {
    const six = digits.length < 6 ? [...digits.slice(0, 3)].map((d) => d + d).join('') : digits.slice(0, 6)
    return !isGrey([0, 2, 4].map((i) => parseInt(six.slice(i, i + 2), 16)))
  })
  const rgb = [...value.matchAll(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)[^)]*\)/gi)].filter((m) => !isGrey([1, 2, 3].map((i) => Number(m[i]))))
  // Forms that are not read above are refused outright, and so is a colour's name.
  const form = value.match(/\b(?:hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\(/gi) ?? []
  const named = value.replace(/var\([^)]*\)/g, '').match(NAMED) ?? []
  const other = [...form, ...named]
  return [...hex.map((m) => m[0]), ...rgb.map((m) => m[0]), ...other]
}

const declarations = [...css.matchAll(/--cb-([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1] as string, m[2] as string] as const)

describe('only effort has colour', () => {
  it('the checker finds a new colour in every way of writing one', () => {
    for (const planted of ['#00c853', '#ff69b4', '#0c5', 'rgb(0 200 83)', 'rgba(255, 105, 180, 0.5)', 'hsl(140 100% 39%)', 'oklch(70% 0.2 150)', 'hotpink', 'pink', 'green']) {
      expect(coloured(planted), planted).not.toEqual([])
    }
    for (const fine of ['#efefec', '#141414', 'rgb(20 20 20 / 0.5)', 'var(--cb-zone-3)', "'Inter Variable', system-ui", '0.875rem']) {
      expect(coloured(fine), fine).toEqual([])
    }
  })

  it('every value in tokens.css is grey, but for the zones and the providers’ marks', () => {
    expect(declarations.length).toBeGreaterThan(80)
    const found = declarations.filter(([name, value]) => !(name in ZONES) && !PROVIDERS.includes(name) && coloured(value).length > 0)
    expect(found).toEqual([])
  })

  it('the zones keep their values, so that no new colour comes in under their names', () => {
    for (const [name, value] of Object.entries(ZONES)) {
      expect(declarations.filter(([n]) => n === name), name).toEqual([[name, value]])
    }
  })

  it('every custom property of tokens.css is a --cb- one, which the check above reads', () => {
    expect(css.match(/(?<![\w(-])--(?!cb-)[a-z][a-z0-9-]*\s*:/g)).toBeNull()
  })
})
