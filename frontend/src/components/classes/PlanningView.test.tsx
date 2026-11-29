import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { InterpretationItem } from '../../api/interpretationItems'
import { I18nProvider } from '../../i18n/I18n'
import { PlanningView } from './PlanningView'

// The planning layout (#1579) marks the reading with `interpretation`, the test id the class page
// gives the reading after the first version (`InterpretationNote`); the e2e specs wait for it.

const ITEMS: InterpretationItem[] = [
  { path: 'length_min', origin: 'explicit', reasonCode: null, value: 45, quote: 'a 45 minute ride' },
  { path: 'climbs', origin: 'not_as_asked', reasonCode: 'too_many', value: 9, quote: null },
]

function show(items: readonly InterpretationItem[] | null) {
  render(
    <I18nProvider initial="en">
      <PlanningView request={null} items={items} />
    </I18nProvider>,
  )
}

describe('the planning layout', () => {
  it('marks the reading once it is there, with what was not done as asked inside it', () => {
    show(ITEMS)
    const reading = screen.getByTestId('interpretation')
    expect(screen.getByTestId('planning-view')).toContainElement(reading)
    expect(reading).toContainElement(screen.getByRole('region', { name: 'Not as asked' }))
  })

  it.each([
    ['not read yet', null],
    ['an empty reading', []],
  ])('marks no reading for %s', (_why, items) => {
    show(items)
    expect(screen.getByTestId('planning-view')).toBeInTheDocument()
    expect(screen.queryByTestId('interpretation')).toBeNull()
  })
})
