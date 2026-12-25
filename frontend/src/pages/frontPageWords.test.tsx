import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { legalDa } from '../i18n/legal.da'
import { legalEn } from '../i18n/legal.en'
import { legalSv } from '../i18n/legal.sv'
import { DAY_MS } from '../lib/dayStore'
import { recallExample, rememberExample } from '../lib/exampleHandoff'
import { rememberRequest } from '../lib/startRequest'
import { keepWords, recallWords } from '../lib/waitingWords'
import { SIGNED_IN, fakeApi, json, reason } from '../test/fakeApi'
import { SESSION_ROUTES, jobBody } from '../test/jobFixtures'
import { renderAt } from '../test/render'
import { SPOTIFY_STATUS_OK, connectionsBody } from '../test/songFixtures'

// #1663: the front page's words on the start page after sign-in, in both flows. The API is faked.

const WORDS = '30 minutes, two climbs, hard'
const CLASS_ID = '11111111-2222-3333-4444-555555555555'

const routes = (composer: boolean) => ({
  ...SESSION_ROUTES,
  'GET /api/connections': { ...connectionsBody(true), composer_flow: composer },
  'GET /api/connections/spotify': SPOTIFY_STATUS_OK,
  'GET /api/music/mowl-playlists': { playlists: [] },
  'POST /api/jobs': () => json(jobBody('queued', { kind: 'interpret_request' }), 201),
})
const box = () => screen.findByLabelText<HTMLTextAreaElement>('Describe your class')
const kept = () => window.localStorage.getItem('classbeat.words')

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  window.sessionStorage.clear()
})

describe.each([
  ['composer', true, /^Start/],
  ['classic', false, 'Design my class'],
] as const)('the start page, %s', (_, composer, startName) => {
  it('has the words waiting, uses them once and starts nothing by itself', async () => {
    keepWords(WORDS)
    const api = fakeApi(routes(composer))
    renderAt('/classes/new')
    expect(await box()).toHaveValue(WORDS)
    expect(await box()).toHaveFocus()
    expect(screen.getByTestId('front-page-note')).toHaveTextContent('Written on the front page, in this browser.')
    await waitFor(() => {
      expect(kept()).toBeNull()
    })
    expect(await screen.findByText('A rough shape')).toBeInTheDocument()
    expect(api.calls.filter((c) => c.method !== 'GET')).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: startName }))
    await waitFor(() => {
      expect(api.to('POST', '/api/jobs')).toHaveLength(1)
    })
    expect(api.to('POST', '/api/jobs')[0]?.body).toMatchObject({ input: { request: WORDS } })
    cleanup()
    renderAt('/classes/new')
    expect(await box()).toHaveValue('')
  })

  it('takes them away on one press, and says nothing more once they are changed', async () => {
    keepWords(WORDS)
    fakeApi(routes(composer))
    renderAt('/classes/new')
    fireEvent.change(await box(), { target: { value: `${WORDS}!` } })
    expect(screen.queryByTestId('front-page-note')).toBeNull()
    fireEvent.change(await box(), { target: { value: WORDS } })
    fireEvent.click(screen.getByRole('button', { name: 'Clear the box' }))
    expect(await box()).toHaveValue('')
    expect(await box()).toHaveFocus()
    expect(kept()).toBeNull()
  })

  it("leaves the instructor's own draft alone, and the words where they are", async () => {
    keepWords(WORDS)
    rememberRequest(CLASS_ID, { request: 'My own words', music: null, sport: 'cycling' })
    fakeApi(routes(composer))
    renderAt(`/classes/new?from=${CLASS_ID}`)
    expect(await box()).toHaveValue('My own words')
    expect(screen.queryByTestId('front-page-note')).toBeNull()
    expect(recallWords()).toBe(WORDS)
  })

  it('goes before an example kept earlier, and after one asked for by its link', async () => {
    keepWords(WORDS)
    rememberExample('hill-challenge')
    fakeApi(routes(composer))
    renderAt('/classes/new?example=hill-challenge')
    expect((await box()).value).not.toBe(WORDS)
    expect(recallWords()).toBe(WORDS)
    cleanup()
    rememberExample('hill-challenge')
    renderAt('/classes/new')
    expect(await box()).toHaveValue(WORDS)
    expect(recallExample()).toBe('hill-challenge')
  })

  it('ignores and removes words that are too old', async () => {
    keepWords(WORDS, Date.now() - DAY_MS)
    fakeApi(routes(composer))
    renderAt('/classes/new')
    expect(await box()).toHaveValue('')
    expect(kept()).toBeNull()
  })

  it('takes no text from a link', async () => {
    fakeApi(routes(composer))
    renderAt('/classes/new?words=hello&prompt=hello&request=hello')
    expect(await box()).toHaveValue('')
  })
})

describe('the words stay for the way back', () => {
  it('while MOWL is not connected', async () => {
    keepWords(WORDS)
    fakeApi({ ...routes(true), 'GET /api/connections': { connections: [], composer_flow: true } })
    renderAt('/classes/new')
    expect(await screen.findByText(/connect/i)).toBeInTheDocument()
    expect(recallWords()).toBe(WORDS)
  })

  it('while Spotify must be connected before the button works', async () => {
    keepWords(WORDS)
    fakeApi({ ...routes(false), 'GET /api/connections': connectionsBody(false), 'GET /api/connections/spotify': { ...SPOTIFY_STATUS_OK, status: 'not_connected' } })
    renderAt('/classes/new')
    expect(await box()).toHaveValue(WORDS)
    expect(screen.getByRole('button', { name: 'Design my class' })).toBeDisabled()
    expect(recallWords()).toBe(WORDS)
  })
})

describe('signed out', () => {
  it('the start page neither shows nor removes them', async () => {
    keepWords(WORDS)
    fakeApi({})
    renderAt('/classes/new')
    await screen.findByText('This page is for signed-in users.')
    expect(document.body).not.toHaveTextContent(WORDS)
    expect(recallWords()).toBe(WORDS)
  })

  it('a sign-out removes them, and one that failed does not', async () => {
    const home = { 'GET /api/auth/session': SIGNED_IN, 'GET /api/classes': { classes: [] } }
    fakeApi({ ...home, 'POST /api/auth/logout': reason(500, 'boom') })
    keepWords(WORDS)
    renderAt('/')
    await userEvent.click(await screen.findByRole('button', { name: 'ann@example.test' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }))
    await screen.findByRole('alert')
    expect(recallWords()).toBe(WORDS)
    fakeApi({ ...home, 'POST /api/auth/logout': {} })
    await userEvent.click(screen.getByRole('button', { name: 'ann@example.test' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }))
    await waitFor(() => {
      expect(kept()).toBeNull()
    })
  })
})

describe('deleting the account', () => {
  it('removes them, and a deletion that was refused does not', async () => {
    let refused = true
    fakeApi({
      'GET /api/auth/session': SIGNED_IN,
      'GET /api/auth/identities': { password: true, identities: [], providers: [] },
      'GET /api/auth/mfa': { enabled: false, confirmed_at: null, recovery_codes_left: 0 },
      'GET /api/auth/sessions': { sessions: [] },
      'GET /api/classes': { classes: [] },
      'POST /api/account/delete': () => (refused ? reason(400, 'confirmation_mismatch') : new Response(null, { status: 204 })),
    })
    keepWords(WORDS)
    renderAt('/account#data')
    const remove = async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Delete my account' }))
      const dialog = within(await screen.findByRole('dialog', { name: 'Delete your account?' }))
      fireEvent.change(dialog.getByLabelText('Your email'), { target: { value: 'ann@example.test' } })
      fireEvent.click(dialog.getByRole('button', { name: 'Delete for good' }))
    }
    await remove()
    await screen.findByRole('alert')
    expect(recallWords()).toBe(WORDS)
    refused = false
    await remove()
    await waitFor(() => {
      expect(window.location.pathname).toBe('/en')
    })
    expect(kept()).toBeNull()
  })
})

describe('the privacy page', () => {
  const PROMISES = {
    en: [
      'open sign-in or sign-up, or change the language there, or turn out to be signed in already', 'when the page has to load again because a part of it did not arrive', 'used for 24 hours', 'removed the next time this site is opened in that browser; until then they stay there',
      'not sent to us before you start a class yourself', 'when the class screen has used them', 'when you sign out', 'when you delete your account', 'when you delete them on the front page',
      'go back into the box, or give way to what you have already written in the new page, and are no longer kept',
      'not open within a minute, they wait like other kept words: for 24 hours, and the front page says so and lets you delete them, and they take the place of words you had kept earlier. Otherwise those stay as they were',
    ],
    sv: [
      'öppnar inloggningen eller registreringen, eller byter språk där, eller visar dig vara inloggad redan', 'när sidan måste laddas om för att en del av den inte kom fram', 'användas i 24 timmar', 'tas bort nästa gång webbplatsen öppnas i den webbläsaren; fram till dess finns de kvar där',
      'skickas inte till oss förrän du själv startar ett pass', 'när passskärmen har använt dem', 'när du loggar ut', 'när du raderar ditt konto', 'när du tar bort dem på förstasidan',
      'läggs de tillbaka i rutan, eller ger plats för det du redan har skrivit på den nya sidan, och sparas inte längre',
      'inte öppnas inom en minut väntar de som andra sparade ord: i 24 timmar, och förstasidan säger det och låter dig ta bort dem, och de ersätter ord som sparats tidigare. Annars är de tidigare orden kvar som de var',
    ],
    da: [
      'åbner login eller oprettelse, eller skifter sprog der, eller viser dig at være logget ind allerede', 'når siden må indlæses igen, fordi en del af den ikke nåede frem', 'bruges i 24 timer', 'fjernes, næste gang webstedet åbnes i den browser; indtil da ligger de der stadig',
      'sendes ikke til os, før du selv starter et hold', 'når holdskærmen har brugt dem', 'når du logger ud', 'når du sletter din konto', 'når du sletter dem på forsiden',
      'sættes de tilbage i feltet, eller viger for det, du allerede har skrevet på den nye side, og gemmes ikke længere',
      'ikke åbner inden for et minut, venter de som andre gemte ord: i 24 timer, og forsiden siger det og lader dig slette dem, og de erstatter ord, der er gemt tidligere. Ellers bliver de tidligere ord, som de var',
    ],
  }
  const TEXTS = { en: legalEn, sv: legalSv, da: legalDa }
  it.each(['en', 'sv', 'da'] as const)('says in %s what is kept, for how long and what removes it', (code) => {
    const text = TEXTS[code]['privacy.cookies.p6']
    for (const promise of [...PROMISES[code], '(classbeat.words)', '(classbeat.words-language)']) expect(text).toContain(promise)
  })

  it('shows it among the browser storage', async () => {
    fakeApi({})
    renderAt('/privacy')
    expect(await screen.findByText(legalEn['privacy.cookies.p6'])).toBeInTheDocument()
  })
})
