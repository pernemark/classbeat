import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../App'
import { CARRY_MS, keepWords, recallWords } from '../lib/waitingWords'
import { setDocumentLoader } from '../router/Router'
import { SIGNED_IN, fakeApi } from '../test/fakeApi'
import { renderAt } from '../test/render'

// #1663, ADR 0043 section 6: the start page's box on the front page, before there is an account. The layout,
// the real takeover and the network are e2e/tests/front-page-box.spec.ts.

const WORDS = '30 minutes, two climbs, hard'
const box = () => screen.getByLabelText<HTMLTextAreaElement>('Describe your class')
const write = (words: string) => {
  fireEvent.change(box(), { target: { value: words } })
}
const join = () => screen.getByRole('link', { name: 'Join by invite' })

let went: string[] = []
beforeEach(() => {
  went = []
  setDocumentLoader((target) => went.push(target))
})
afterEach(() => {
  setDocumentLoader(null)
  cleanup()
  document.body.innerHTML = ''
  window.localStorage.clear()
  window.sessionStorage.clear()
})

describe('the front page', () => {
  it('draws the words as the start page does, and corrects them in place', async () => {
    fakeApi({})
    renderAt('/')
    expect(screen.getByText('An example, not your class.')).toBeInTheDocument()
    write(WORDS)
    expect(await screen.findByText('A rough shape')).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('list', { name: 'So far' })).getByRole('button', { name: 'Change 2 climbs' }))
    fireEvent.click(screen.getByRole('button', { name: '3 climbs' }))
    expect(box()).toHaveValue('30 minutes, 3 climbs, hard')
  })

  it('has a box that no browser memory, form or link can carry', () => {
    fakeApi({})
    renderAt('/?example=hill-challenge&prompt=hello&words=hello&request=hello')
    expect(box()).toHaveValue('')
    expect(box()).toHaveAttribute('autocomplete', 'off')
    expect(box()).not.toHaveAttribute('name')
    expect(box().closest('form')).toBeNull()
    expect(box()).toHaveAttribute('maxlength', '2000')
  })

  it('sends nothing and keeps nothing while the visitor writes', async () => {
    const api = fakeApi({})
    renderAt('/')
    await screen.findByRole('link', { name: 'Sign in' })
    const before = api.calls.length
    await userEvent.type(box(), WORDS)
    await screen.findByText('A rough shape')
    await new Promise((resolve) => setTimeout(resolve, 1100)) // past the pause that reads the shape out
    expect(api.calls).toHaveLength(before)
    expect(window.localStorage.getItem('classbeat.words')).toBeNull()
    expect(window.sessionStorage).toHaveLength(0)
  })

  it.each([
    ['Join by invite', '/en/signup'],
    ['Sign up', '/en/signup'],
    ['Sign in', '/en/signin'],
  ])('keeps the words when "%s" is pressed, and says nothing of them in the address or a request', async (name, target) => {
    const api = fakeApi({})
    renderAt('/')
    const link = await screen.findByRole('link', { name })
    write(WORDS)
    fireEvent.click(link)
    expect(went).toEqual([target])
    expect(recallWords()).toBe(WORDS)
    expect(JSON.stringify(api.calls.map((c) => [c.path, c.body, [...c.headers]]))).not.toMatch(/climbs|minutes/)
  })

  it('keeps nothing for a link that leads elsewhere, or from an empty box', () => {
    fakeApi({})
    renderAt('/')
    fireEvent.click(join())
    expect(recallWords()).toBeNull()
    write(WORDS)
    fireEvent.click(screen.getAllByRole('link', { name: 'Privacy' })[0]!)
    expect(went).toHaveLength(2)
    expect(recallWords()).toBeNull()
  })

  it.each([
    ['the left button', 'click', { button: 0 }, true],
    ['Ctrl and the left button', 'click', { button: 0, ctrlKey: true }, true],
    ['Shift and the left button', 'click', { button: 0, shiftKey: true }, true],
    ['Meta and the left button', 'click', { button: 0, metaKey: true }, true],
    ['the middle button', 'auxclick', { button: 1 }, true],
    ['the right button', 'auxclick', { button: 2 }, false],
    ['the right button, as its menu', 'contextmenu', { button: 2 }, false],
    ['a side button', 'auxclick', { button: 3 }, false],
    ['Alt and the left button, a download', 'click', { button: 0, altKey: true }, false],
  ])('%s on the link: kept only when it opens it', (_, type, init, keeps) => {
    fakeApi({})
    renderAt('/')
    write(WORDS)
    const press = new MouseEvent(type, { bubbles: true, cancelable: true, ...init })
    press.preventDefault() // jsdom would follow the link
    fireEvent(join(), press)
    expect(recallWords()).toBe(keeps ? WORDS : null)
  })

  it('keeps the words when the link is opened from the keyboard', async () => {
    fakeApi({})
    renderAt('/')
    write(WORDS)
    join().focus()
    await userEvent.keyboard('{Enter}')
    expect(went).toEqual(['/en/signup'])
    expect(recallWords()).toBe(WORDS)
  })

  it('goes on to sign-up when the browser keeps nothing', () => {
    fakeApi({})
    renderAt('/')
    write(WORDS)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    fireEvent.click(join())
    expect(went).toEqual(['/en/signup'])
    expect(screen.queryByTestId('words-waiting')).toBeNull()
  })

  it('says that words are kept without showing them, and deletes them on request', () => {
    keepWords(WORDS)
    fakeApi({})
    renderAt('/')
    expect(box()).toHaveValue('')
    expect(document.body).not.toHaveTextContent(WORDS)
    fireEvent.click(within(screen.getByTestId('words-waiting')).getByRole('button', { name: 'Delete them' }))
    expect(recallWords()).toBeNull()
    expect(screen.queryByTestId('words-waiting')).toBeNull()
    expect(box()).toHaveFocus()
  })

  it.each([
    ['still kept', false, WORDS],
    ['used or removed since', true, ''],
  ])('brought back by the browser with the words %s: the box follows', (_, gone, shown) => {
    fakeApi({})
    renderAt('/')
    write(WORDS)
    fireEvent.click(join())
    if (gone) window.localStorage.clear()
    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    })
    expect(box()).toHaveValue(shown)
    expect(screen.queryAllByTestId('words-waiting')).toHaveLength(gone ? 0 : 1)
  })

  it.each([
    ['used or removed there', WORDS, ''],
    ['written on since', `${WORDS} and more`, `${WORDS} and more`],
  ])('open in another tab, with the words %s: the box follows', (_, inBox, shown) => {
    fakeApi({})
    renderAt('/')
    write(WORDS)
    fireEvent.click(join())
    write(inBox)
    window.localStorage.removeItem('classbeat.words')
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'another' }))
    })
    expect(box()).toHaveValue(inBox)
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'classbeat.words' }))
    })
    expect(box()).toHaveValue(shown)
    expect(screen.queryByTestId('words-waiting')).toBeNull()
  })

  it('has what was written after a change of language, in the box alone and once', async () => {
    fakeApi({ 'GET /api/auth/session': { authenticated: false, csrf_token: 'a', locales: ['en', 'sv', 'da'] } })
    renderAt('/')
    const picker = await screen.findByLabelText('Language')
    write(WORDS)
    fireEvent.change(picker, { target: { value: 'sv' } })
    expect(went).toEqual(['/sv'])
    expect(JSON.stringify({ ...window.sessionStorage })).not.toContain('climbs')
    cleanup()
    renderAt('/')
    expect(box()).toHaveValue(WORDS)
    expect(recallWords()).toBeNull()
    expect(window.sessionStorage).toHaveLength(0)
    expect(screen.queryByTestId('words-waiting')).toBeNull()
    cleanup()
    renderAt('/')
    expect(box()).toHaveValue('')
  })

  /** The words are written, the language is changed, and the new page is served: nothing of the client yet. */
  const changeLanguage = async (words: string) => {
    fakeApi({ 'GET /api/auth/session': { authenticated: false, csrf_token: 'a', locales: ['en', 'sv', 'da'] } })
    renderAt('/')
    const picker = await screen.findByLabelText('Language')
    write(words)
    fireEvent.change(picker, { target: { value: 'sv' } })
    cleanup()
  }

  it('keeps what was already typed in the page of the new language, and drops the carried words', async () => {
    await changeLanguage(WORDS)
    document.body.innerHTML = '<div id="early"><textarea data-front-box=""></textarea></div>'
    document.querySelector('textarea')!.value = 'newer words'
    const { container } = renderAt('/')
    expect(container.querySelector('textarea')).toHaveValue('newer words')
    expect(window.localStorage.getItem('classbeat.words')).toBeNull()
    expect(within(container).queryByTestId('words-waiting')).toBeNull()
  })

  it('lets the words wait like others when the page of the new language takes more than a minute', async () => {
    await changeLanguage(WORDS)
    const late = Date.now() + CARRY_MS
    vi.spyOn(Date, 'now').mockReturnValue(late)
    renderAt('/')
    expect(box()).toHaveValue('')
    expect(recallWords(late)).toBe(WORDS)
    expect(window.sessionStorage).toHaveLength(0)
    fireEvent.click(within(screen.getByTestId('words-waiting')).getByRole('button', { name: 'Delete them' }))
    expect(recallWords(late)).toBeNull()
  })

  it('leaves words that an earlier press kept as they were, with their old time', async () => {
    const pressed = Date.now() - 3600 * 1000
    keepWords('kept by the press', pressed)
    const entry = window.localStorage.getItem('classbeat.words')
    await changeLanguage(WORDS)
    expect(recallWords()).toBe(WORDS) // should the new page never come
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
    expect(box()).toHaveValue(WORDS)
    expect(window.localStorage.getItem('classbeat.words')).toBe(entry)
    expect(screen.getByTestId('words-waiting')).toBeInTheDocument()
  })

  it('takes neither another tab\'s newer words nor removed ones for its own', async () => {
    await changeLanguage(WORDS)
    keepWords('of another tab', Date.now() + 1)
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 2)
    renderAt('/')
    expect(box()).toHaveValue('')
    expect(recallWords()).toBe('of another tab')
    cleanup()
    vi.restoreAllMocks()
    keepWords('kept by the press')
    await changeLanguage(WORDS)
    window.localStorage.clear() // signed out in another tab
    renderAt('/')
    expect(box()).toHaveValue('')
    expect(recallWords()).toBeNull()
  })

  it('takes nothing back in another tab, or when the change of language is a while ago', () => {
    fakeApi({})
    for (const mark of [null, String(Date.now() - CARRY_MS), String(Date.now() + 5000), 'x']) {
      window.sessionStorage.clear()
      if (mark !== null) window.sessionStorage.setItem('classbeat.words-language', mark)
      keepWords(WORDS)
      renderAt('/')
      expect(box()).toHaveValue('')
      expect(screen.getByTestId('words-waiting')).toBeInTheDocument()
      cleanup()
    }
  })

  it('leaves words that were never kept in a page the browser brings back', () => {
    fakeApi({})
    renderAt('/')
    write(WORDS)
    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    })
    expect(box()).toHaveValue(WORDS)
  })

  it('takes over what was typed before the scripts ran, with the focus and the caret', () => {
    fakeApi({})
    document.body.innerHTML = '<div id="early"><textarea data-front-box=""></textarea></div>'
    const early = document.querySelector('textarea')!
    early.value = WORDS
    early.focus()
    early.setSelectionRange(3, 5)
    window.history.replaceState(null, '', '/en')
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
    const mine = [...document.querySelectorAll('textarea')].find((area) => area !== early)!
    expect(mine).toHaveValue(WORDS)
    expect(mine).toHaveFocus()
    expect([mine.selectionStart, mine.selectionEnd]).toEqual([3, 5])
  })

  it('leaves the focus alone when the early box did not have it', () => {
    fakeApi({})
    document.body.innerHTML = '<div id="early"><textarea data-front-box=""></textarea></div>'
    renderAt('/')
    expect(document.body).toHaveFocus()
  })
})

describe('a visitor who turns out to be signed in', () => {
  it('has the words written meanwhile waiting for the start page', async () => {
    let answer: (session: unknown) => void = () => undefined
    fakeApi({
      'GET /api/auth/session': () => new Promise((resolve) => { answer = resolve }),
      'GET /api/classes': { classes: [] },
    })
    renderAt('/')
    write(WORDS)
    await act(async () => {
      answer(SIGNED_IN)
      await Promise.resolve()
    })
    expect(await screen.findByRole('button', { name: 'ann@example.test' })).toBeInTheDocument()
    expect(recallWords()).toBe(WORDS)
  })
})

describe('sign-in after the front page', () => {
  it('goes to the start page while words wait, with the path alone in what is sent', async () => {
    keepWords(WORDS)
    const api = fakeApi({
      'GET /api/auth/oauth/providers': { providers: ['google'] },
      'POST /api/auth/oauth/google/start': { authorization_url: 'about:blank#idp' },
    })
    renderAt('/signin')
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with Google' }))
    await waitFor(() => {
      expect(api.to('POST', '/api/auth/oauth/google/start')).toHaveLength(1)
    })
    expect(api.to('POST', '/api/auth/oauth/google/start')[0]?.body).toMatchObject({ return_to: '/classes/new' })
    expect(JSON.stringify(api.calls.map((c) => [c.path, c.body]))).not.toMatch(/climbs|minutes/)
  })
})
