import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { scanSource, scanText } from './readScan'
import { CATCHING_READS, RAW_READS, READ_SITES } from './readSites'

const HELP = 'what each word means is at the top of src/test/readSites.ts'
const MISSING = `Reads that are not in src/test/readSites.ts. Decide what the user gets when each one fails or brings no answer, build and test that, then list it there (${HELP}). A read that only moved needs its new name`
const STALE = 'Entries of src/test/readSites.ts that no longer read anything there. Remove them, or give a moved one its new name'

const without = (all: readonly string[], known: readonly string[]) => all.filter((one) => !known.includes(one))

/** What is listed and what is found, as the two complaints the test makes. */
const compare = (found: readonly string[], listed: readonly string[]) => ({ missing: without(found, listed), stale: without(listed, found) })

describe('every read of the page is listed with what happens when it brings nothing (#1649)', () => {
  const scan = scanSource(join(import.meta.dirname, '..'))

  it('lists every read, and nothing that is gone', () => {
    const { missing, stale } = compare(scan.sites, Object.keys(READ_SITES))
    expect.soft(missing, MISSING).toEqual([]) // a moved read is told both ways at once
    expect(stale, STALE).toEqual([])
  })

  it('lists every read in api/ that catches a failure', () => {
    const { missing, stale } = compare(scan.catching, CATCHING_READS)
    expect(missing, 'Reads in api/ that catch something. Rethrow every failure the page must know of, then add them to CATCHING_READS in src/test/readSites.ts').toEqual([])
    expect(stale, STALE).toEqual([])
  })

  it('lists every request in api/ that must bring its own deadline', () => {
    const { missing, stale } = compare(scan.raw, RAW_READS)
    expect(missing, 'Requests in api/ that do not go through `get`. Use `get`, or give it a deadline (`withDeadline`) and add it to RAW_READS in src/test/readSites.ts').toEqual([])
    expect(stale, STALE).toEqual([])
  })

  it('says why, wherever the user gets no way to read again', () => {
    const bare = Object.entries(READ_SITES).filter(([, handling]) => !/^(retry|poll|action|caller)(: \S.{7,})?$|^(message|optional): \S.{5,}$/.test(handling))
    expect(bare, HELP).toEqual([])
  })
})

describe('the scan itself: a planted read is found', () => {
  const base = {
    'api/client.ts':
      'export async function send(m: string, p: string) { return fetch(p, { method: m }) }\n' +
      'export function request(m: string, p: string) { return send(m, p) }\n' +
      "export function get(p: string) { return request('GET', p) }",
    'api/plan.ts':
      "import { get, request } from './client'\n" +
      "export const getPlan = () => get('/api/plan')\n" +
      "export const setPlan = () => request('POST', '/api/plan')\n" +
      "export function change(m: 'POST' | 'DELETE') { return request(m, '/api/plan') }\n" +
      'export type Plan = { name: string }',
    'hooks/usePlan.ts': "import { getPlan } from '../api/plan'\nexport function usePlan() { return getPlan() }",
    'components/Card.tsx': "import { usePlan } from '../hooks/usePlan'\nexport function Card() { return usePlan() }",
  }
  const known = ['components/Card.tsx Card: usePlan', 'hooks/usePlan.ts usePlan: getPlan']
  const planted = (file: string, text: string) => without(scanText({ ...base, [file]: text }).sites, known)

  it('finds the read in a hook and each use of the hook, and stops at the component', () => {
    const sites = scanText({ ...base, 'pages/Page.tsx': "import { Card } from '../components/Card'\nexport function Page() { return Card }" }).sites
    expect(sites).toEqual(known)
  })

  it.each([
    ['a read', "import { getPlan } from '../api/plan'\nexport function New() { return getPlan() }", 'New: getPlan'],
    ['a read handed to something else', "import { getPlan } from '../api/plan'\nexport function New(p: { use: (f: unknown) => null }) { return p.use(getPlan) }", 'New: getPlan'],
    ['a read under another name', "import { getPlan as other } from '../api/plan'\nexport function New() { return other() }", 'New: getPlan'],
    ['a read through a namespace', "import * as plan from '../api/plan'\nexport function New() { return plan.getPlan() }", 'New: getPlan'],
    ['a read in a module loaded later', "export async function New() { return (await import('../api/plan')).getPlan() }", 'New: getPlan'],
    ['a read in a module loaded later, with then', "export function New() { return import('../api/plan').then((m) => m.getPlan()) }", 'New: getPlan'],
    ['the client itself', "import { get } from '../api/client'\nexport function New() { return get('/api/plan') }", 'New: get'],
    ['a request that names GET', "import { request } from '../api/client'\nexport function New() { return request('GET', '/api/plan') }", 'New: request'],
    ['the browser\u2019s fetch', "export function New() { return fetch('/api/plan') }", 'New: fetch'],
    ['an event stream', "export function New() { return new EventSource('/api/plan') }", 'New: EventSource'],
    ['a hook that reads', "import { usePlan } from '../hooks/usePlan'\nexport function New() { return usePlan() }", 'New: usePlan'],
    ['a read outside any function', "import { getPlan } from '../api/plan'\nvoid getPlan()", '(top): getPlan'],
  ])('%s', (_, text, site) => {
    expect(planted('components/New.tsx', text)).toEqual([`components/New.tsx ${site}`])
  })

  it('a second read in the same place is another site', () => {
    const twice = "import { getPlan } from '../api/plan'\nexport function New() { return [getPlan(), getPlan()] }"
    expect(planted('components/New.tsx', twice)).toEqual(['components/New.tsx New: getPlan', 'components/New.tsx New: getPlan (2)'])
  })

  it('a write and a type are not reads', () => {
    const text = "import { change, setPlan, type Plan } from '../api/plan'\nexport function New(p: Plan) { return [p, setPlan(), change('DELETE')] }"
    expect(planted('components/New.tsx', text)).toEqual([])
  })

  it('a moved read is missing under its new name and stale under the old one', () => {
    const sites = scanText({ ...base, 'components/Card.tsx': '', 'components/Moved.tsx': base['components/Card.tsx'] }).sites
    expect(compare(sites, known)).toEqual({ missing: ['components/Moved.tsx Card: usePlan'], stale: ['components/Card.tsx Card: usePlan'] })
  })

  it('a request in api/ that goes past the client is named', () => {
    const past = "export const getPast = () => fetch('/api/x')"
    expect(without(scanText({ ...base, 'api/past.ts': past }).raw, scanText(base).raw)).toEqual(['api/past.ts getPast: fetch'])
  })

  it('a read in api/ that catches a failure is named', () => {
    const quiet = "import { get } from './client'\nexport const getQuiet = () => get('/api/x').catch(() => null)"
    expect(scanText({ ...base, 'api/quiet.ts': quiet }).catching).toEqual(['api/quiet.ts getQuiet'])
  })
})
