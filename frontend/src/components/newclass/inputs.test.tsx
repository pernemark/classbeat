import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { TextArea } from './inputs'

// jsdom loads no stylesheet, so the class is what can be told here; the computed font is checked in a browser
// (e2e/tests/start-first-screen.spec.ts). There is no preflight: without it a textarea is set in monospace.
describe('TextArea', () => {
  it('uses the body font, also with classes of its own', () => {
    render(<TextArea label="Words" className="text-xl" />)
    expect(screen.getByLabelText('Words')).toHaveClass('font-sans', 'text-xl')
  })
})
