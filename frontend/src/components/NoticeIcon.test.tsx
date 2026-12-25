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

  it.each(['info', 'success', 'error'] as const)('a %s Notice draws it, hidden from assistive technology', (kind) => {
    render(<Notice kind={kind}>words</Notice>)
    const box = screen.getByText('words')
    expect(box).toHaveAttribute('data-kind', kind)
    expect(box.querySelector('svg.notice__icon')).toHaveAttribute('aria-hidden', 'true')
  })
})
