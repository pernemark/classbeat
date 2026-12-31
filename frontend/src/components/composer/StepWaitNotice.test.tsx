import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { I18nProvider } from '../../i18n/I18n'
import type { StepWait } from '../../lib/composer/classStep_policy'
import { StepWaitNotice, type WaysOn } from './StepWaitNotice'

// ADR 0043 section 2: a step that went wrong is a warning (an icon and the warning edge); a step that
// only takes time stays a quiet line.
const WARNED: Record<StepWait, boolean> = {
  checkFailed: true,
  unsure: true,
  notFound: true,
  paused: false,
  sending: false,
  checking: false,
  message: false,
  swapping: false,
  replaced: false,
  approving: false,
  accepted: false,
  rereading: false,
  running: false,
  noProgram: false,
}

const nothing = () => undefined
const ways: WaysOn = {
  reread: null,
  read: { failure: null, reading: false, retry: nothing },
  onCheck: nothing,
  onSendAgain: nothing,
  onWithoutMessage: nothing,
}

describe('StepWaitNotice', () => {
  it.each(Object.entries(WARNED) as [StepWait, boolean][])('%s is a warning: %s', (wait, warned) => {
    render(
      <I18nProvider initial="en">
        <StepWaitNotice step={{ kind: 'approve', wait }} ways={ways} />
      </I18nProvider>,
    )
    const box = screen.getByTestId('step-wait').parentElement
    expect(box?.classList.contains('notice')).toBe(warned)
    expect(box?.getAttribute('data-kind')).toBe(warned ? 'warning' : null)
    expect(box?.querySelector('svg.notice__icon') !== null).toBe(warned)
    // #1688: what went wrong is said in the bar and the title line too, not only in the open sheet.
    expect(screen.queryByRole('alert') !== null).toBe(warned)
  })
})
