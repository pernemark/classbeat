import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { withoutComments } from '../test/withoutComments'
import { Notice } from './forms'

// ADR 0043 section 2: a status has no colour, so each `.notice` has an icon, however it is written.
const srcDir = join(import.meta.dirname, '..')

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? walk(path) : [path]
  })
}

/** A `notice` class on an element: a literal, a template, or an expression that holds the word. */
const NOTICE = /className=(?:"(?:[^"]* )?notice(?: [^"]*)?"|\{[^}]*?['`]notice(?=[ '`])[^}]*\})/g

const uses = walk(srcDir)
  .filter((path) => path.endsWith('.tsx') && !path.endsWith('.test.tsx'))
  .map((path) => [relative(srcDir, path).split(sep).join('/'), withoutComments(path, readFileSync(path, 'utf8'))] as const)
  .map(([name, code]) => [name, code.match(NOTICE)?.length ?? 0, code.match(/<NoticeIcon\b/g)?.length ?? 0] as const)
  .filter(([, notices]) => notices > 0)

/** Each notice's `data-kind` and the kind of the icon that follows it, as written. */
function kinds(code: string): [string, string][] {
  return [...code.matchAll(NOTICE)].map((found) => {
    const rest = code.slice(found.index)
    const icon = /<NoticeIcon kind=(\{[^}]*\}|"[^"]*")/.exec(rest)
    const tag = code.slice(code.lastIndexOf('<', found.index), found.index + (icon?.index ?? 0))
    return [/data-kind=(\{[^}]*\}|"[^"]*")/.exec(tag)?.[1] ?? '"info"', icon?.[1] ?? 'none']
  })
}

const sources = new Map(
  walk(srcDir)
    .filter((path) => path.endsWith('.tsx') && !path.endsWith('.test.tsx'))
    .map((path) => [relative(srcDir, path).split(sep).join('/'), withoutComments(path, readFileSync(path, 'utf8'))]),
)

describe('every notice has an icon', () => {
  it('finds the ways a notice is written', () => {
    for (const planted of ['className="notice"', 'className="notice mb-3"', 'className="m-0 notice"', "className={x ? 'notice flex' : 'flex'}"]) {
      expect(planted.match(NOTICE), planted).toHaveLength(1)
    }
    for (const fine of ['className="notice__icon"', 'className="cookie-notice"']) expect(fine.match(NOTICE), fine).toBeNull()
    expect(uses.length).toBeGreaterThan(10)
  })

  it.each(uses)('%s gives each of its %i notices an icon', (_name, notices, icons) => {
    expect(icons).toBeGreaterThanOrEqual(notices)
  })

  // A warning icon on an info edge, or the other way round, says two things.
  it.each(uses.filter(([name]) => name !== 'components/forms.tsx' && name !== 'components/composer/StepWaitNotice.tsx'))(
    '%s gives each notice the icon of its own kind',
    (name) => {
      for (const [kind, icon] of kinds(sources.get(name) ?? '')) expect(icon).toBe(kind)
    },
  )

  it.each(['info', 'success', 'warning', 'error'] as const)('a %s Notice draws it, hidden from assistive technology', (kind) => {
    render(<Notice kind={kind}>words</Notice>)
    const box = screen.getByText('words')
    expect(box).toHaveAttribute('data-kind', kind)
    expect(box.querySelector('svg.notice__icon')).toHaveAttribute('aria-hidden', 'true')
  })
})
