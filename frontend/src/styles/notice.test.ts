import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { withoutComments } from '../test/withoutComments'

// ADR 0043 section 2: a status has no colour, so its edge's weight carries it. The error's is the
// strongest, then a warning's and good news'; a plain notice only has the separating line.
const css = withoutComments('forms.css', readFileSync(join(import.meta.dirname, 'forms.css'), 'utf8'))

function border(selector: string): string {
  const escaped = selector.replace(/[.[\]'=]/g, '\\$&')
  const rules = [...css.matchAll(new RegExp(String.raw`(?:^|\n)${escaped} \{([^}]*)\}`, 'g'))]
  expect(rules, selector).toHaveLength(1)
  const found = [...(rules[0]?.[1] ?? '').matchAll(/(?<![\w-])border:\s*([^;]+);/g)]
  expect(found, selector).toHaveLength(1)
  return found[0]?.[1] ?? ''
}

describe('the weight of a notice', () => {
  it.each([
    ['.notice', '1px solid var(--cb-line)'],
    [".notice[data-kind='success']", '2px solid var(--cb-text)'],
    [".notice[data-kind='warning']", '2px solid var(--cb-text)'],
    [".notice[data-kind='error']", '3px solid var(--cb-text)'],
  ])('%s has the edge %s', (selector, edge) => {
    expect(border(selector)).toBe(edge)
  })
})

describe('placeholders', () => {
  it('are muted ink in every field (their contrast: tokens.test.ts)', () => {
    expect(css).toMatch(/\n\s*::placeholder \{\s*color: var\(--cb-muted\);\s*opacity: 1;\s*\}/)
  })
})
