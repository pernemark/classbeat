import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { InterpretationItem } from '../../api/interpretationItems'
import { I18nProvider } from '../../i18n/I18n'
import type { RevisionState } from '../../hooks/useClassData'
import type { ClassStep } from '../../lib/composer/classStep_policy'
import type { SaveFlow } from '../classes/useSaveFlow'
import { SaveArea } from './SaveArea'

const OFF: InterpretationItem = {
  path: 'shape.2',
  origin: 'not_as_asked',
  reasonCode: 'shape_off',
  value: { kind: 'efforts', count: { min: 7, max: 7 } },
  found: 5,
  quote: null,
}
const FLOW = {
  mode: null,
  hasSaved: false,
  showUpdate: false,
  canWrite: true,
  savedId: null,
  current: 'r1',
  number: 1,
  summary: { soundless: false },
  action: { busy: false, error: null, upgrade: false },
  setMode: () => undefined,
} as unknown as SaveFlow
const SAVE: ClassStep = { kind: 'save', wait: null }

function show(props: { notAsked?: readonly InterpretationItem[]; step?: ClassStep; flow?: SaveFlow; version?: RevisionState }) {
  return render(
    <I18nProvider initial="en">
      <SaveArea flow={props.flow ?? FLOW} step={props.step ?? SAVE} chip="draft" currentOrigin="design_with_songs" version={props.version ?? { status: 'none' }} differed={false} notAsked={props.notAsked} />
    </I18nProvider>,
  )
}

// The button itself is the class's next step (classStep_policy.test.ts, StepAction.test.tsx).
describe('SaveArea: Not as asked before Save', () => {
  it.each<ClassStep>([SAVE, { kind: 'update', wait: null }, { kind: 'save', wait: 'running' }])('lists what is not as asked while the step is $kind', (step) => {
    show({ notAsked: [OFF], step })
    expect(screen.getByTestId('not-asked-before').textContent).toContain('Section 3: you asked for 7 efforts; this version has 5')
  })

  it('shows nothing when the version is as asked, or when no Save is offered', () => {
    const view = show({ notAsked: [] })
    expect(screen.queryByTestId('not-asked-before')).toBeNull()
    view.unmount()
    show({ notAsked: [OFF], step: { kind: 'none' } })
    expect(screen.queryByTestId('not-asked-before')).toBeNull()
  })

  it.each(['save', 'update', 'overwrite'])('keeps the list inside the open %s confirmation, which has the focus', (mode) => {
    show({ notAsked: [OFF], step: { kind: 'none' }, flow: { ...FLOW, mode } as SaveFlow })
    const confirm = screen.getByRole('group', { name: 'Confirm' })
    expect(confirm).toHaveFocus()
    expect(screen.getByTestId('not-asked-before').closest('[role="group"]')).toBe(confirm)
  })
})

it.each<[string, RevisionState, string]>([
  ['is being read', { status: 'loading' }, 'What is not as you asked has not been read yet.'],
  ['could not be read', { status: 'failed', failure: 'failed', reading: false, retry: () => undefined }, 'We could not check what is not as you asked.'],
])('says it in the confirmation when the version %s', (_, version, text) => {
  show({ step: { kind: 'none' }, flow: { ...FLOW, mode: 'save' }, version })
  expect(screen.getByRole('group', { name: 'Confirm' })).toHaveTextContent(text)
})

describe('SaveArea says nothing twice', () => {
  const BUSY = { ...FLOW, busy: true, writing: false } as SaveFlow
  const NO_PROGRAM = { ...FLOW, hasSaved: true, upToDate: false } as SaveFlow
  it('leaves the reasons to the button that shows them, and says them when no button does', () => {
    const wait = 'Wait for the running task to finish first.'
    const view = show({ flow: BUSY, step: { kind: 'save', wait: 'running' } })
    expect(screen.queryByText(wait)).toBeNull()
    view.unmount()
    const none = show({ flow: BUSY, step: { kind: 'none' } })
    expect(screen.getByText(wait)).toBeInTheDocument()
    none.unmount()
    const program = show({ flow: NO_PROGRAM, step: { kind: 'update', wait: 'noProgram' } })
    expect(screen.queryByTestId('update-unavailable')).toBeNull()
    program.unmount()
    show({ flow: NO_PROGRAM, step: { kind: 'none' } })
    expect(screen.getByTestId('update-unavailable')).toBeInTheDocument()
  })
})
