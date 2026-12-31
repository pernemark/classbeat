import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// High contrast and paper are two style sheets of their own (ADR 0043). Nothing else would fail if
// one of them were no longer loaded, or lost what it is for.
const src = join(import.meta.dirname, '..')
const read = (file: string) => readFileSync(join(src, file), 'utf8')

describe('the forced colours and print sheets', () => {
  it.each(['forced.css', 'print.css'])('%s is loaded', (sheet) => {
    expect(read('main.tsx')).toContain(`import './styles/${sheet}'`)
  })

  it('says what is chosen, current and filled in the system colours', () => {
    const sheet = read('styles/forced.css')
    expect(sheet).toContain('@media (forced-colors: active)')
    for (const rule of ["button[aria-pressed='true']", "[role='tab'][data-state='active']", "[role='radio'][aria-checked='true']", "[role='switch'][data-state='checked']", "nav a[aria-current='page']", '.bg-progress']) {
      expect(sheet).toContain(rule)
    }
  })

  it('prints without the site around the class', () => {
    const sheet = read('styles/print.css')
    expect(sheet).toContain('@media print')
    for (const rule of ['[data-frame-top]', '#main-content footer', '[data-tab-bar]', '[data-action-bar]', '.class-bar', '.cookie-notice', '[data-screen-only]']) {
      expect(sheet).toContain(rule)
    }
    expect(sheet).toContain('display: none !important')
  })

  // #1688: the classic page printed the buttons and the text box of these two panels.
  it('prints nothing to press in the panels that change songs', () => {
    const sheet = read('styles/print.css')
    for (const rule of ['#change-songs button', '#change-songs textarea', "[data-testid='beat-one'] button"]) expect(sheet).toContain(rule)
    expect(read('components/songs/ChangeSongs.tsx')).toContain("CHANGE_SONGS_ID = 'change-songs'")
    expect(read('components/classes/BeatOnePanel.tsx')).toContain('data-testid="beat-one"')
  })
})
