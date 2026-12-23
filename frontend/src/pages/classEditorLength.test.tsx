import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { fakeAnimations } from '../test/animations'
import { CLASS_PATH, REV1, REV2, CONTENT, classBody, revisionBody } from '../test/classFixtures'
import { EDITS_PATH, EDIT_PAGE, HASH2, editorRoutes, overlayBody, timelineBody } from '../test/editorApi'
import { fakeApi } from '../test/fakeApi'
import { renderAt } from '../test/render'

const fake = fakeAnimations()

const longer = {
  ...CONTENT,
  segments: CONTENT.segments.map((s, i) => (i === 0 ? { ...s, intervals: [{ ...s.intervals[0], sec: 600 }] } : s)),
}

describe('the class length in the editor', () => {
  it('shows the length still, keeps still through a boundary drag, and rolls to the length an edit made', async () => {
    let edited = false
    fakeApi(
      editorRoutes({
        [`GET ${CLASS_PATH}`]: () => classBody({ studio: true, ...(edited ? { current_revision_id: REV2, current_revision_number: 2 } : {}) }),
        [`GET ${CLASS_PATH}/revisions/${REV2}`]: revisionBody(REV2, 2, longer),
        [`GET ${CLASS_PATH}/overlay`]: () => overlayBody(edited ? REV2 : REV1),
        [`GET ${CLASS_PATH}/timeline`]: () => timelineBody(edited ? REV2 : REV1),
        [`POST ${EDITS_PATH}`]: () => {
          edited = true
          return { revision_id: REV2, number: 2, content_hash: HASH2, hints: [] }
        },
      }),
    )
    renderAt(EDIT_PAGE)
    const length = await screen.findByTestId('class-length')
    expect(length).toHaveTextContent('Length22:00')
    // A boundary being moved changes nothing until it is committed.
    const handle = await screen.findByRole('slider', { name: /^End of block 1,/ })
    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    expect(length).toHaveTextContent('Length22:00')
    expect(fake.made).toHaveLength(0)
    fireEvent.keyDown(handle, { key: 'Escape' })

    const toolbar = screen.getByTestId('editor-toolbar')
    fireEvent.change(within(toolbar).getByRole('spinbutton'), { target: { value: '27' } })
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Set length' }))
    await waitFor(() => {
      expect(fake.made.length).toBeGreaterThan(0)
    })
    // The same element, not a new one: the toolbar is made afresh, the length is not.
    expect(screen.getByTestId('class-length')).toBe(length)
    expect(length.querySelector('.sr-only')).toHaveTextContent('27:00')
  })
})
