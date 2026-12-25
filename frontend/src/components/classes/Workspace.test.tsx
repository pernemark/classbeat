import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Workspace } from './Workspace'

function tabs() {
  const onTab = vi.fn()
  render(<Workspace chat={null} work={null} tab="class" onTab={onTab} />)
  return { onTab, tab: screen.getByRole('tab', { name: 'Class' }) }
}

describe('the Chat and Class tabs', () => {
  it('change with an arrow key', () => {
    const { onTab, tab } = tabs()
    fireEvent.keyDown(tab, { key: 'ArrowLeft' })
    expect(onTab).toHaveBeenCalledWith('chat')
  })

  it.each(['altKey', 'ctrlKey', 'metaKey'])('leave an arrow with %s to the browser', (modifier) => {
    const { onTab, tab } = tabs()
    expect(fireEvent.keyDown(tab, { key: 'ArrowLeft', [modifier]: true })).toBe(true)
    expect(onTab).not.toHaveBeenCalled()
  })
})
