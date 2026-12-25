import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { en } from '../i18n/en'
import { scanWritesSource, scanWritesText } from './writeScan'
import { COOKIE_PENDING, PENDING, WRITE_SITES } from './writeSites'

const HELP = 'what each word means is at the top of src/test/writeSites.ts'
const MISSING = `Writes that are not in src/test/writeSites.ts. Read what the server does with each one, decide what the user gets when no answer comes, build and test that, then list it there (${HELP}). A write that only moved needs its new name`
const STALE = 'Entries of src/test/writeSites.ts that no longer write anything there. Remove them, or give a moved one its new name'

const without = (all: readonly string[], known: readonly string[]) => all.filter((one) => !known.includes(one))
const compare = (found: readonly string[], listed: readonly string[]) => ({ missing: without(found, listed), stale: without(listed, found) })

describe('every write of the page is listed with what happens when no answer comes (#1650)', () => {
  const scan = scanWritesSource(join(import.meta.dirname, '..'))
  const handled = Object.keys(WRITE_SITES)
  const pending = Object.values(PENDING).flat()

  it('lists every write once, and nothing that is gone', () => {
    const { missing, stale } = compare(scan.sites, [...handled, ...pending])
    expect.soft(missing, MISSING).toEqual([])
    expect.soft(stale, STALE).toEqual([])
    expect(handled.filter((site) => pending.includes(site)), 'Both handled and pending').toEqual([])
  })

  it('lists no write as handled that can wait for ever', () => {
    expect(handled.filter((site) => scan.unbounded.includes(site)), 'Give the request in api/ a listener (`postListening`) or a deadline (`postGivingUp`)').toEqual([])
  })

  it('keeps nothing pending that has been given a listener or a deadline', () => {
    expect(without(pending, scan.unbounded), `Say in WRITE_SITES what the user gets now (${HELP})`).toEqual([])
  })

  it('knows which writes set the session cookie without `sessionWrite`', () => {
    const api = join(import.meta.dirname, '../api')
    const parts = readdirSync(api)
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
      .flatMap((file) => readFileSync(join(api, file), 'utf8').split(/^export /m))
    const ordered = (name: string) => {
      const found = parts.filter((part) => new RegExp(`^(async function|function|const) ${name}\\b`).test(part))
      expect(found, name).toHaveLength(1)
      return found[0]?.includes('sessionWrite(') === true
    }
    const listed = Object.values(COOKIE_PENDING).flat()
    expect(without(listed, scan.sites), STALE).toEqual([])
    expect(['login', 'signinFinish', 'logout', 'logoutAll'].map(ordered)).toEqual([true, true, true, true])
    expect(listed.filter((site) => ordered(site.split(': ')[1] ?? '')), 'In `sessionWrite` now: take it off COOKIE_PENDING').toEqual([])
  })

  it('names a text that exists, or says why another try is harmless', () => {
    const bare = Object.entries(WRITE_SITES).filter(([, handling]) => {
      const [word, ...rest] = handling.split(': ')
      const text = rest.join(': ')
      if (word === 'unknown') return !(text in en)
      return word === 'again' ? text.length < 10 : handling !== 'caller'
    })
    expect(bare, HELP).toEqual([])
  })
})

describe('the scan itself: a planted write is found', () => {
  const base = {
    'api/client.ts':
      'export async function send(m: string, p: string, o?: object) { return fetch(p, { method: m }) }\n' +
      'export function request(m: string, p: string, o: object = {}) { return send(m, p, o) }\n' +
      "export function get(p: string) { return request('GET', p) }\n" +
      "export function post(p: string) { return request('POST', p, { body: {} }) }\n" +
      "export function postListening(p: string, listener: () => void) { return request('POST', p, { listener }) }\n" +
      "export function postGivingUp(p: string) { return request('POST', p, { timeoutMs: 1 }) }",
    'api/plan.ts':
      "import { get, post, postGivingUp, postListening, request } from './client'\n" +
      "export const getPlan = () => get('/api/plan')\n" +
      "export const setPlan = () => post('/api/plan')\n" +
      "export const heard = (listener: () => void) => postListening('/api/plan', listener)\n" +
      "export const givenUp = () => postGivingUp('/api/plan')\n" +
      "function change(m: 'POST' | 'DELETE') { return request(m, '/api/plan') }\n" +
      "export const dropPlan = () => change('DELETE')",
    'hooks/usePlan.ts': "import { setPlan } from '../api/plan'\nexport function usePlan() { return setPlan }",
    'components/Card.tsx': "import { usePlan } from '../hooks/usePlan'\nexport function Card() { return usePlan() }",
  }
  const known = ['components/Card.tsx Card: usePlan', 'hooks/usePlan.ts usePlan: setPlan']
  const planted = (text: string) => {
    const { sites, unbounded } = scanWritesText({ ...base, 'components/New.tsx': text })
    return { sites: without(sites, known), unbounded: without(unbounded, known) }
  }

  it.each([
    ['a write', "import { setPlan } from '../api/plan'\nexport function New() { return setPlan() }", 'New: setPlan'],
    ['a write handed to something else', "import { setPlan } from '../api/plan'\nexport function New(p: { use: (f: unknown) => null }) { return p.use(setPlan) }", 'New: setPlan'],
    ['a write under another name', "import { setPlan as other } from '../api/plan'\nexport function New() { return other() }", 'New: setPlan'],
    ['a write through a namespace', "import * as plan from '../api/plan'\nexport function New() { return plan.setPlan() }", 'New: setPlan'],
    ['a write in a module loaded later', "export async function New() { return (await import('../api/plan')).setPlan() }", 'New: setPlan'],
    ['a DELETE through a helper', "import { dropPlan } from '../api/plan'\nexport function New() { return dropPlan() }", 'New: dropPlan'],
    ['a hook that writes', "import { usePlan } from '../hooks/usePlan'\nexport function New() { return usePlan() }", 'New: usePlan'],
    ['the client itself', "import { post } from '../api/client'\nexport function New() { return post('/api/plan') }", 'New: post'],
    ['a request that names no GET', "import { request } from '../api/client'\nexport function New() { return request('PUT', '/api/plan') }", 'New: request'],
    ['a request whose method cannot be seen', "import { request } from '../api/client'\nexport function New(p: { m: string }) { return request(p.m, '/api/plan') }", 'New: request'],
    ['the browser\u2019s fetch with a method', "export function New() { return fetch('/api/plan', { method: 'POST' }) }", 'New: fetch'],
    ['a fetch whose options cannot be seen', "export function New(p: { o: object }) { return fetch('/api/plan', p.o) }", 'New: fetch'],
    ['a write outside any function', "import { setPlan } from '../api/plan'\nvoid setPlan()", '(top): setPlan'],
  ])('%s, and that it can wait for ever', (_, text, site) => {
    expect(planted(text)).toEqual({ sites: [`components/New.tsx ${site}`], unbounded: [`components/New.tsx ${site}`] })
  })

  it.each([['heard'], ['givenUp']])('a write with a listener or a deadline is a site that ends (%s)', (name) => {
    expect(planted(`import { ${name} } from '../api/plan'\nexport function New() { return ${name}(() => undefined) }`)).toEqual({
      sites: [`components/New.tsx New: ${name}`],
      unbounded: [],
    })
  })

  it('a read is not a write', () => {
    const text = "import { getPlan } from '../api/plan'\nexport function New() { return [getPlan(), fetch('/api/x'), fetch('/api/x', { headers: {} })] }"
    expect(planted(text)).toEqual({ sites: [], unbounded: [] })
  })

  it('a second write in the same place is another site', () => {
    const twice = "import { setPlan } from '../api/plan'\nexport function New() { return [setPlan(), setPlan()] }"
    expect(planted(twice).sites).toEqual(['components/New.tsx New: setPlan', 'components/New.tsx New: setPlan (2)'])
  })
})
