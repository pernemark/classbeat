import { act, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { countSlow } from '../api/slow'
import { en } from '../i18n/en'
import { I18nProvider } from '../i18n/I18n'
import { PromptLayer } from './PromptLayer'

// A guard prompt covers the page and every dialog, so a slow write is said in it too (#1727).
it('says in the prompt that a write takes long', () => {
  render(
    <I18nProvider initial="en">
      <PromptLayer labelledBy="title">
        <h2 id="title">Confirm</h2>
      </PromptLayer>
    </I18nProvider>,
  )
  expect(screen.queryByText(en['common.slow'])).toBeNull()
  let uncount!: () => void
  act(() => {
    uncount = countSlow()
  })
  expect(screen.getByRole('dialog')).toContainElement(screen.getByText(en['common.slow']))
  act(uncount)
  expect(screen.queryByText(en['common.slow'])).toBeNull()
})
