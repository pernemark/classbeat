import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MiniProfile } from './MiniProfile'

describe('MiniProfile', () => {
  it('draws one bar per interval, coloured by zone', () => {
    const { container } = render(
      <MiniProfile
        profile={[
          [2, 60],
          [4, 120],
        ]}
      />,
    )
    expect(screen.getByRole('img')).toBeInTheDocument()
    expect(container.querySelectorAll('.ride-bar')).toHaveLength(2)
    expect(container.querySelector('.ride-bar')).toHaveClass('fill-zone-2')
    expect(container.querySelector('.ride-outline')).not.toHaveAttribute('stroke-dasharray')
  })

  it('shows a dashed placeholder, not an empty stage, when there is no profile yet', () => {
    const { container } = render(<MiniProfile profile={[]} />)
    const placeholder = screen.getByRole('img')
    expect(placeholder).toHaveClass('border-dashed')
    expect(container.querySelector('svg')).toBeNull()
  })

  it.each([-300, Number.NaN, Number.POSITIVE_INFINITY])('leaves out an interval of %f s and fills its width with the others', (sec) => {
    const { container } = render(<MiniProfile profile={[[2, 600], [4, sec], [Number.NaN, 600]]} />)
    expect([...container.querySelectorAll('.ride-bar')].map((b) => [b.getAttribute('data-x0'), b.getAttribute('data-x1')])).toEqual([['0', '100'], ['100', '200']])
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/)
  })
})
