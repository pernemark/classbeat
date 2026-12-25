import { render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { AuthSplit } from '../auth/AuthSplit'
import { HowItWorks } from '../landing/HowItWorks'
import { LandingHero } from '../landing/LandingHero'
import { EmptyPicture } from './EmptyPicture'
import { I18nProvider } from '../../i18n/I18n'
import { RouterProvider } from '../../router/Router'
import { SLOTS } from './imageSlots'
import { SlotPicture } from './SlotPicture'

function setTheme(theme: 'dark' | 'light') {
  document.documentElement.setAttribute('data-theme', theme)
}

const wrap = (ui: React.ReactNode) =>
  render(
    <I18nProvider initial="en">
      <RouterProvider>{ui}</RouterProvider>
    </I18nProvider>,
  )

afterEach(() => {
  document.documentElement.removeAttribute('data-theme')
})

describe('SlotPicture', () => {
  it('draws AVIF, WebP and JPEG with the size set, lazily, and a decorative one with an empty alt', () => {
    setTheme('dark')
    const { container } = wrap(<SlotPicture slot="authPanel" sizes="100vw" />)
    const sources = [...container.querySelectorAll('source')]
    expect(sources.map((s) => s.getAttribute('type'))).toEqual(['image/avif', 'image/webp', 'image/jpeg'])
    expect(sources[0]?.getAttribute('srcset')).toBe('/img/auth-panel-dark-480.avif 480w, /img/auth-panel-dark-960.avif 960w')
    const img = container.querySelector('img')
    expect(img).toHaveAttribute('src', '/img/auth-panel-dark-960.jpg')
    expect(img).toHaveAttribute('width', '960')
    expect(img).toHaveAttribute('height', '1200')
    expect(img).toHaveAttribute('loading', 'lazy')
    // decorative: empty alt and hidden from assistive technology
    expect(img).toHaveAttribute('alt', '')
    expect(img).toHaveAttribute('aria-hidden', 'true')
  })

  it('follows the theme: the light picture on light, so only one is in the page', () => {
    setTheme('light')
    const { container } = wrap(<SlotPicture slot="authPanel" sizes="100vw" />)
    expect(container.querySelector('img')).toHaveAttribute('src', '/img/auth-panel-light-960.jpg')
    expect(container.querySelectorAll('img')).toHaveLength(1)
  })

  it('gives a described picture its alt text and the theme\'s own picture, undimmed', () => {
    for (const theme of ['dark', 'light'] as const) {
      setTheme(theme)
      const { unmount } = wrap(<SlotPicture slot="stepDescribe" sizes="100vw" />)
      expect(screen.getByRole('img', { name: 'An instructor writing a class plan on a notepad' })).toHaveAttribute(
        'src',
        `/img/step-describe-${theme}-768.jpg`,
      )
      expect(document.querySelector('[data-slot="stepDescribe"]')).not.toHaveClass('slot--dim')
      unmount()
    }
  })

  it('dims a light-only picture on dark', () => {
    setTheme('dark')
    const saved = SLOTS.stepDescribe
    SLOTS.stepDescribe = { ...saved, sets: { light: saved.sets.light } }
    try {
      wrap(<SlotPicture slot="stepDescribe" sizes="100vw" />)
      expect(document.querySelector('[data-slot="stepDescribe"]')).toHaveClass('slot--dim')
      expect(document.querySelector('[data-slot="stepDescribe"] img')).toHaveAttribute('src', '/img/step-describe-light-768.jpg')
    } finally {
      SLOTS.stepDescribe = saved
    }
  })

  it('draws nothing for a slot with no picture', () => {
    setTheme('light')
    const saved = SLOTS.stepSave
    SLOTS.stepSave = { ...saved, sets: {} }
    try {
      const { container } = wrap(<SlotPicture slot="stepSave" sizes="100vw" />)
      expect(container.querySelector('picture')).toBeNull()
    } finally {
      SLOTS.stepSave = saved
    }
  })
})

describe('HowItWorks', () => {
  it('shows a described picture on every card, the theme\'s own set in light and in dark', () => {
    for (const theme of ['light', 'dark'] as const) {
      setTheme(theme)
      const { container, unmount } = wrap(<HowItWorks />)
      expect(container.querySelectorAll('picture')).toHaveLength(3)
      expect(within(container).getAllByRole('listitem')).toHaveLength(3)
      expect(within(container).getAllByRole('img')).toHaveLength(3)
      expect(container.querySelectorAll('.slot--dim')).toHaveLength(0)
      expect([...container.querySelectorAll('img')].map((i) => i.getAttribute('src'))).toEqual([
        `/img/step-describe-${theme}-768.jpg`,
        `/img/step-approve-${theme}-768.jpg`,
        `/img/step-save-${theme}-768.jpg`,
      ])
      unmount()
    }
  })

  it('shows no pictures while one step has none, in either theme (the row never mixes)', () => {
    const saved = SLOTS.stepSave
    SLOTS.stepSave = { ...saved, sets: {} }
    try {
      for (const theme of ['light', 'dark'] as const) {
        setTheme(theme)
        const { container, unmount } = wrap(<HowItWorks />)
        expect(container.querySelectorAll('picture')).toHaveLength(0)
        expect(within(container).getAllByRole('listitem')).toHaveLength(3)
        unmount()
      }
    } finally {
      SLOTS.stepSave = saved
    }
  })
})

describe('EmptyPicture', () => {
  it('keeps the text and adds a decorative, lazy picture of the theme', () => {
    for (const theme of ['light', 'dark'] as const) {
      setTheme(theme)
      const { container, unmount } = wrap(
        <EmptyPicture slot="emptyClasses">
          <p>No classes yet</p>
        </EmptyPicture>,
      )
      expect(screen.getByText('No classes yet')).toBeInTheDocument()
      const img = container.querySelector('[data-slot="emptyClasses"] img')
      expect(img).toHaveAttribute('alt', '')
      expect(img).toHaveAttribute('aria-hidden', 'true')
      expect(img).toHaveAttribute('loading', 'lazy')
      expect(img).toHaveAttribute('src', `/img/empty-home-${theme}-768.jpg`)
      expect(container.querySelector('.slot--dim')).toBeNull()
      unmount()
    }
  })

  it('never asks for more than the 18 rem the picture is drawn at', () => {
    setTheme('light')
    const { container } = wrap(
      <EmptyPicture slot="emptyClasses">
        <p>No classes yet</p>
      </EmptyPicture>,
    )
    const sources = [...container.querySelectorAll('source')]
    expect(sources.length).toBeGreaterThan(0)
    for (const source of sources) {
      expect(source.getAttribute('sizes')).toBe('(min-width: 40rem) 18rem, min(100vw, 18rem)')
    }
  })

  it('draws only the text when the slot has no picture', () => {
    setTheme('light')
    const saved = SLOTS.emptyHome
    SLOTS.emptyHome = { ...saved, sets: {} }
    try {
      const { container } = wrap(
        <EmptyPicture slot="emptyHome">
          <p>Nothing here</p>
        </EmptyPicture>,
      )
      expect(screen.getByText('Nothing here')).toBeInTheDocument()
      expect(container.querySelector('picture')).toBeNull()
      expect(container.querySelector('.empty-pic')).toBeNull()
    } finally {
      SLOTS.emptyHome = saved
    }
  })
})

describe('LandingHero', () => {
  it('keeps the title, the lead, the box and the one button over the ride, with no photo (ADR 0043)', () => {
    setTheme('dark')
    const { container } = wrap(<LandingHero />)
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Join by invite' })).toHaveAttribute('href', '/en/signup')
    expect(container.querySelectorAll('img')).toHaveLength(0)
    expect(container.querySelector('.hero__ride svg')).toHaveClass('flex-1')
  })
})

describe('AuthSplit', () => {
  it('puts a decorative panel beside the card, shown by CSS on a desktop only', () => {
    setTheme('light')
    const { container } = wrap(
      <AuthSplit>
        <section>card</section>
      </AuthSplit>,
    )
    expect(screen.getByText('card')).toBeInTheDocument()
    const panel = container.querySelector('aside.auth-panel')
    expect(panel).toHaveAttribute('aria-hidden', 'true')
    expect(panel?.querySelector('img')).toHaveAttribute('alt', '')
    expect(container.firstElementChild).toHaveClass('auth-split--panel')
  })

  it('puts the dark panel picture beside the card on dark', () => {
    setTheme('dark')
    const { container } = wrap(
      <AuthSplit>
        <section>card</section>
      </AuthSplit>,
    )
    const panel = container.querySelector('aside.auth-panel')!
    expect(panel.querySelector('img')).toHaveAttribute('src', '/img/auth-panel-dark-960.jpg')
    // Every file the panel can load is the dark set's: the AVIF, WebP and JPEG sources too, never a light one.
    const files = [...panel.querySelectorAll('source')].flatMap((source) => source.getAttribute('srcset')?.split(', ') ?? [])
    expect(files.length).toBeGreaterThan(0)
    for (const file of files) expect(file).toMatch(/^\/img\/auth-panel-dark-\d+\.(avif|webp|jpg) \d+w$/)
    expect(panel.innerHTML).not.toContain('auth-panel-light')
  })

  it('leaves the card alone when the theme has no panel picture', () => {
    setTheme('dark')
    const saved = SLOTS.authPanel
    SLOTS.authPanel = { ...saved, sets: { light: saved.sets.light }, onDark: 'hide' }
    try {
      const { container } = wrap(
        <AuthSplit>
          <section>card</section>
        </AuthSplit>,
      )
      expect(container.querySelector('aside')).toBeNull()
      expect(container.firstElementChild).not.toHaveClass('auth-split--panel')
    } finally {
      SLOTS.authPanel = saved
    }
  })
})
