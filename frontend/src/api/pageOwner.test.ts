import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SIGNED_IN, fakeApi, json, reason } from '../test/fakeApi'
import { setSwedebeatPreference } from './connections'
import { fetchSessionJson, get, listening, post, postListening, rememberCsrfToken, request } from './client'
import { errorMessage } from './messages'
import { isForOwner, pageBelongsTo, startPage, takeArrival } from './pageOwner'

const reloadPage = vi.hoisted(() => vi.fn())
vi.mock('../lib/reloadPage', () => ({ reloadPage }))

const ANN = SIGNED_IN
const BO = { ...SIGNED_IN, csrf_token: 'csrf-bo', user: { ...SIGNED_IN.user, id: 'u2' } }
const NOBODY = { authenticated: false, csrf_token: 'csrf-anon', user: null }
const TAKEN = { status: 401, reason: 'other_account' }
const heard = () => undefined

beforeEach(() => {
  reloadPage.mockClear()
  window.sessionStorage.clear()
  window.localStorage.clear()
})

/** A page that shows Ann, whose next session read says `now`. `held`: it still has the token of the last read. */
async function annsPage(now: object, { held = false, routes = {} }: { held?: boolean; routes?: Parameters<typeof fakeApi>[0] } = {}) {
  const session = { now: ANN as object }
  const api = fakeApi({
    'GET /api/auth/session': () => session.now,
    'POST /api/x': (_: unknown, headers: Headers) =>
      headers.get('X-CSRF-Token') === (session.now as typeof ANN).csrf_token ? { ok: true } : reason(403, 'csrf_token_invalid'),
    ...routes,
  })
  await fetchSessionJson()
  pageBelongsTo(ANN.user.id)
  if (!held) rememberCsrfToken(null)
  session.now = now
  return { api, session, sent: () => api.calls.filter((call) => call.method !== 'GET').length }
}

describe('a page whose account is not the one signed in any more', () => {
  it.each([
    ['a write that is waited for', () => postListening('/api/x', {}, heard)],
    ['a write without a listener', () => post('/api/x')],
    ['the Swedebeat preference, which has no listener', () => setSwedebeatPreference(true)],
    ['a change of the account', () => postListening('/api/auth/password/change', {}, heard)],
    ['sign out everywhere', () => postListening('/api/auth/logout-all', {}, heard)],
    ['a path under /api/auth/ that nobody listed', () => post('/api/auth/something-new')],
    ['a session read by itself', () => fetchSessionJson()],
  ])('%s: loads the page again, and nothing is sent', async (_, act) => {
    const { sent } = await annsPage(BO)
    const pressed = act()
    await expect(pressed).rejects.toMatchObject(TAKEN)
    await expect(pressed.catch(errorMessage)).resolves.toMatch(/^Another account is now signed in in this browser/)
    expect(reloadPage).toHaveBeenCalledOnce()
    expect(sent()).toBe(0)
  })

  it('finds out from the refused token, and does not send it again', async () => {
    const { sent } = await annsPage(BO, { held: true })
    await expect(postListening('/api/x', {}, heard)).rejects.toMatchObject(TAKEN)
    expect(sent()).toBe(1)
    expect(reloadPage).toHaveBeenCalledOnce()
  })

  it('finds out from a refused read, and shows nothing of the other account', async () => {
    await annsPage(BO, { routes: { 'GET /api/y': reason(401, 'not_authenticated') } })
    await expect(get('/api/y')).rejects.toMatchObject(TAKEN)
    expect(reloadPage).toHaveBeenCalledOnce()
  })

  it('sends nothing more until it is loaded, not even what waited already, and reads nothing', async () => {
    let answer: (session: object) => void = () => undefined
    const { api, session, sent } = await annsPage(new Promise((resolve) => { answer = resolve }))
    const waiting = [post('/api/x'), postListening('/api/x', {}, heard), listening('DELETE', '/api/x', heard)]
    session.now = BO
    await expect(fetchSessionJson()).rejects.toMatchObject(TAKEN)
    answer(BO)
    for (const press of waiting) await expect(press).rejects.toMatchObject(TAKEN)
    const asked = api.calls.length
    session.now = ANN
    for (const act of [() => post('/api/x'), () => postListening('/api/auth/logout', {}, heard), () => get('/api/x')]) {
      await expect(act()).rejects.toMatchObject(TAKEN)
    }
    expect(api.calls).toHaveLength(asked)
    expect(sent()).toBe(0)
    expect(reloadPage).toHaveBeenCalledOnce()
  })

  it('leaves nothing of the first user in the tab, and tells the next page once', async () => {
    await annsPage(BO)
    window.sessionStorage.setItem('classbeat.design-input.j1', '{"brief":"mine"}')
    window.sessionStorage.setItem('anything.new', 'mine')
    window.localStorage.setItem('classbeat.example', '{}')
    window.localStorage.setItem('classbeat.theme', 'dark')
    await expect(post('/api/x')).rejects.toMatchObject(TAKEN)
    expect(Object.keys(window.sessionStorage)).toEqual(['classbeat.other-account'])
    expect(Object.keys(window.localStorage)).toEqual(['classbeat.theme'])
    expect([takeArrival(), takeArrival()]).toEqual([true, false])
  })
})

describe('a load that does not happen', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is tried again by a later press, and still nothing is sent', async () => {
    const { api, sent } = await annsPage(BO)
    await expect(post('/api/x')).rejects.toMatchObject(TAKEN)
    const asked = api.calls.length
    window.sessionStorage.setItem('classbeat.design-input.j1', 'mine')
    for (const [at, act] of [() => post('/api/x'), () => postListening('/api/auth/logout', {}, heard)].entries()) {
      vi.advanceTimersByTime(5000)
      await expect(act()).rejects.toMatchObject(TAKEN)
      expect(reloadPage).toHaveBeenCalledTimes(at + 2)
    }
    expect(Object.keys(window.sessionStorage)).toEqual(['classbeat.other-account'])
    expect(api.calls).toHaveLength(asked)
    expect(sent()).toBe(0)
  })

  it('is not tried by a read, nor over and over by a write that repeats itself', async () => {
    await annsPage(BO)
    await expect(post('/api/x')).rejects.toMatchObject(TAKEN)
    for (let i = 0; i < 10; i++) await expect(post('/api/x')).rejects.toMatchObject(TAKEN)
    expect(reloadPage).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(60_000)
    await expect(get('/api/x')).rejects.toMatchObject(TAKEN)
    await expect(fetchSessionJson()).rejects.toMatchObject(TAKEN)
    expect(reloadPage).toHaveBeenCalledOnce()
  })
})

describe('the page that is loaded next', () => {
  it('clears what a late answer kept after the first clearing, once, and still says why it came', async () => {
    await annsPage(BO)
    await expect(post('/api/x')).rejects.toMatchObject(TAKEN)
    window.sessionStorage.setItem('classbeat.design-input.j1', 'mine') // Ann's request was answered while the page closed
    startPage()
    expect(window.sessionStorage.getItem('classbeat.design-input.j1')).toBeNull()
    window.sessionStorage.setItem('classbeat.chunkReloadAt', '1')
    startPage() // a chunk that failed loads the page once more, and must find its own mark
    expect(window.sessionStorage.getItem('classbeat.chunkReloadAt')).toBe('1')
    expect([takeArrival(), takeArrival()]).toEqual([true, false])
  })

  it('any other load keeps what the tab has', () => {
    window.sessionStorage.setItem('classbeat.design-input.j1', 'mine')
    startPage()
    expect(window.sessionStorage.getItem('classbeat.design-input.j1')).toBe('mine')
  })
})

describe('the rightful user', () => {
  it.each([
    ['the same session', ANN, 1],
    ['a renewed or rotated session, or a second tab', { ...ANN, csrf_token: 'csrf-new' }, 1],
  ])('%s: is sent', async (_, now) => {
    const { api } = await annsPage(now)
    await post('/api/x')
    await postListening('/api/x', {}, heard)
    expect(api.to('POST', '/api/x')).toHaveLength(2)
    expect(reloadPage).not.toHaveBeenCalled()
  })

  it('a rotation under a remembered token: is sent again', async () => {
    const { api } = await annsPage({ ...ANN, csrf_token: 'csrf-new' }, { held: true })
    await postListening('/api/x', {}, heard)
    expect(api.to('POST', '/api/x')).toHaveLength(2)
    expect(reloadPage).not.toHaveBeenCalled()
  })

  it('an ended session takes nothing away, and after a new sign-in elsewhere the page goes on', async () => {
    const { api, session } = await annsPage(NOBODY)
    await expect(postListening('/api/x', {}, heard)).rejects.toMatchObject({ status: 401, reason: 'not_authenticated' })
    expect(reloadPage).not.toHaveBeenCalled()
    session.now = { ...ANN, csrf_token: 'csrf-new' }
    await postListening('/api/x', {}, heard)
    expect(api.to('POST', '/api/x').map((call) => call.headers.get('X-CSRF-Token'))).toEqual(['csrf-anon', 'csrf-new'])
  })

  it('but after a sign-in of somebody else elsewhere it does not', async () => {
    const { session } = await annsPage(NOBODY)
    await expect(postListening('/api/x', {}, heard)).rejects.toMatchObject({ reason: 'not_authenticated' })
    session.now = BO
    await expect(postListening('/api/x', {}, heard)).rejects.toMatchObject(TAKEN)
    expect(reloadPage).toHaveBeenCalledOnce()
  })

  it('who signed in on this page is not another account, and a late read of the time before changes nothing', async () => {
    let answer: (session: object) => void = () => undefined
    const { api, session } = await annsPage(new Promise((resolve) => { answer = resolve }))
    const late = fetchSessionJson()
    pageBelongsTo(null)
    session.now = BO
    await fetchSessionJson()
    pageBelongsTo('u2')
    answer(ANN)
    await late
    await postListening('/api/x', {}, heard)
    expect(api.to('POST', '/api/x').map((call) => call.headers.get('X-CSRF-Token'))).toEqual(['csrf-bo'])
    expect(reloadPage).not.toHaveBeenCalled()
  })

  it('what was pressed before the sign-in is not sent after it, though the read that waited says nothing new', async () => {
    let answer: (session: object) => void = () => undefined
    const { sent } = await annsPage(new Promise((resolve) => { answer = resolve }))
    const press = post('/api/x')
    pageBelongsTo(null)
    answer(BO)
    await expect(press).rejects.toMatchObject({ reason: 'not_authenticated' })
    expect(sent()).toBe(0)
  })

  it('a token read for somebody else before the page showed its account is not used', async () => {
    const session = { now: BO as object }
    const api = fakeApi({ 'GET /api/auth/session': () => session.now, 'POST /api/x': { ok: true } })
    await fetchSessionJson()
    pageBelongsTo(ANN.user.id)
    await expect(post('/api/x')).rejects.toMatchObject(TAKEN)
    expect(api.to('POST', '/api/x')).toHaveLength(0)
  })
})

/** The calls that are for whoever is signed in. Anything else under `/api/auth/` is checked. */
const EXEMPT = [
  'auth/login', 'auth/passkeys/signin/start', 'auth/passkeys/signin/finish', 'auth/logout', 'auth/signup', 'auth/signup/confirm',
  'auth/oauth/pending/email', 'auth/invite-request', 'auth/password/reset/request', 'auth/password/reset/info',
  'auth/password/reset/complete', 'auth/email/revert', 'mail/unsubscribe/confirm',
]

describe('signing in and out, and the public forms', () => {
  it.each(EXEMPT)('%s is sent, whoever is signed in, and the page stays', async (name) => {
    const path = `/api/${name}`
    const { api, sent } = await annsPage(BO, { routes: { [`POST ${path}`]: () => json({ ok: true }) } })
    await request('POST', path, { body: {} })
    expect(api.to('POST', path).map((call) => call.headers.get('X-CSRF-Token'))).toEqual(['csrf-bo'])
    expect(sent()).toBe(1)
    expect(reloadPage).not.toHaveBeenCalled()
    // What it read is not kept: the next write asks again, and finds the other account.
    await expect(post('/api/x')).rejects.toMatchObject(TAKEN)
  })

  it('are the only ones: every other path of the app is checked', () => {
    const sources = import.meta.glob<string>('./*.ts', { query: '?raw', import: 'default', eager: true })
    const paths = Object.entries(sources)
      .filter(([file]) => !file.includes('.test.') && !file.endsWith('/pageOwner.ts'))
      .flatMap(([, text]) => [...text.matchAll(/['"`]\/api\/([a-z/-]+)/g)].map((match) => match[1] as string))
    expect(paths).toEqual(expect.arrayContaining([...EXEMPT, 'auth/logout-all', 'auth/password/change', 'auth/email/change', 'auth/email/confirm']))
    expect([...new Set(paths)].filter((path) => !isForOwner(`/api/${path}`)).sort()).toEqual([...EXEMPT].sort())
  })
})
