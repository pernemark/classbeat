import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DraftSegment } from '../../api/draftTypes'
import type { Song } from '../../api/songs'
import { STEP_MS } from '../../lib/ride/rehearse_calc'
import { ProfileChart } from '../classes/ProfileChart'
import { PartName } from './PartName'
import { RideProvider } from './RideProvider'
import { RideStage } from './RideStage'

const interval = (sec: number, zone: number, cue: string) => ({ sec, zone, rpm: [60, 70] as [number, number], standing: false, cue })
const SEGMENTS: DraftSegment[] = [
  { name: 'Warm up', kind: 'warmup', intervals: [interval(300, 2, 'Easy now')] },
  { name: 'Climb', kind: 'main', intervals: [{ ...interval(600, 5, 'Push'), standing: true, game: 'power_pull' }] },
  { name: 'Cool down', kind: 'cooldown', intervals: [interval(300, 1, 'Breathe')] },
]
const SONGS: Song[] = [
  { position: 1, title: 'Low Tide', artist: 'Marlo', role: 'warm_up', bpm: 118, lengthSec: 1200, startSec: 0, isNew: false, cover: null, openSpotify: null },
]

function Page({ version = 'v1', songs = SONGS, segments = SEGMENTS }: { version?: string; songs?: Song[] | null; segments?: DraftSegment[] }) {
  return (
    <RideProvider version={version} segments={segments} songs={songs} title="Hills">
      <RideStage>
        <ProfileChart segments={segments} title="Hills" songs={null} />
      </RideStage>
      {segments.map((s, i) => (
        <PartName key={s.name} index={i} name={s.name} className="" />
      ))}
    </RideProvider>
  )
}

const slider = () => screen.getByRole('slider', { name: 'Hills: place in the ride' })
const light = () => screen.getByTestId('ride-light')
const press = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
}
const pass = async (ms: number) => {
  await act(() => vi.advanceTimersByTimeAsync(ms))
}

/** As much of Web Audio as the beat uses. */
class FakeAudio {
  static made: FakeAudio[] = []
  static refuses = false
  state = 'suspended'
  clicks: number[] = []
  closed = false
  destination = {}
  private readonly born = performance.now()
  constructor() {
    FakeAudio.made.push(this)
  }
  get currentTime() {
    return (performance.now() - this.born) / 1000
  }
  resume() {
    if (!FakeAudio.refuses) this.state = 'running'
    return Promise.resolve()
  }
  close() {
    this.closed = true
    return Promise.resolve()
  }
  createOscillator() {
    return { frequency: { value: 0 }, connect: (next: unknown) => next, start: (at: number) => this.clicks.push(at), stop: () => undefined }
  }
  createGain() {
    return { gain: { setValueAtTime: () => undefined, exponentialRampToValueAtTime: () => undefined }, connect: () => undefined }
  }
}

const request = vi.fn()
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] })
  FakeAudio.made = []
  FakeAudio.refuses = false
  vi.stubGlobal('AudioContext', FakeAudio)
  vi.stubGlobal('fetch', request)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the place on the ride', () => {
  it('shows its part, zone, cadence, position, cue, time left, song and game', () => {
    render(<Page />)
    for (const text of ['Warm up', 'Zone 2', 'Endurance', '60–70', 'turns a minute', '0:00 to 5:00', 'Seated · Easy now', '5:00', '118 BPM · Low Tide · Marlo']) {
      expect(light()).toHaveTextContent(text)
    }
    fireEvent.keyDown(slider(), { key: 'ArrowRight' })
    for (const text of ['Climb', 'Zone 5', 'Standing', 'Push', '10:00', 'Power Pull']) expect(light()).toHaveTextContent(text)
    // It replaces the chart's own box, and is not a live region.
    expect(screen.queryByTestId('profile-detail')).toBeNull()
    expect(light().closest('[aria-live], [role="status"]')).toBeNull()
  })

  it('puts no `style` attribute in the chart', () => {
    render(<Page />)
    press('Climb')
    expect(screen.getByTestId('ride-head')).toHaveAttribute('x', '25%')
    expect(screen.getByTestId('profile').querySelectorAll('[style]')).toHaveLength(0)
    // #1688: the chart is in px, so the room for the minute labels under the place line is too.
    expect(screen.getByTestId('ride-head').closest('svg')).toHaveClass('h-[calc(100%-28px)]')
  })

  it('is one slider with the whole text of the place', () => {
    render(<Page />)
    expect(screen.getAllByRole('slider')).toHaveLength(1)
    fireEvent.keyDown(slider(), { key: 'ArrowRight' })
    expect(slider()).toHaveAttribute(
      'aria-valuetext',
      '5:00 of 20:00. Climb. Zone 5 VO2max. 60 to 70 turns a minute. Standing. Power Pull. Push. 10:00 left of this interval. 5:00 to 15:00. Song: Low Tide by Marlo. 118 BPM',
    )
    fireEvent.keyDown(slider(), { key: 'End' })
    expect(slider()).toHaveValue('900')
    fireEvent.keyDown(slider(), { key: 'Home' })
    expect(slider()).toHaveValue('0')
    // Assistive technology sets the value itself.
    fireEvent.change(slider(), { target: { value: '400' } })
    expect(light()).toHaveTextContent('Climb')
  })

  it('is moved by the mouse at once, and by a finger only by a tap or a sideways drag', () => {
    render(<Page />)
    const surface = screen.getByTestId('ride-seek')
    vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue({ left: 100, width: 600 } as DOMRect)
    const at = (type: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel', x: number, y: number, pointerType: string) => {
      fireEvent[type](surface, { clientX: x, clientY: y, pointerId: 1, pointerType, button: 0 })
    }
    at('pointerDown', 400, 0, 'mouse')
    expect(slider()).toHaveValue('600')
    at('pointerMove', 550, 0, 'mouse')
    expect(slider()).toHaveValue('900')
    // Past the end of the plot is the class's last second.
    at('pointerMove', 2000, 0, 'mouse')
    expect(light()).toHaveTextContent('0:01')
    at('pointerMove', 550, 0, 'mouse')
    at('pointerUp', 550, 0, 'mouse')

    // Up and down: the page scrolls and the place stays.
    at('pointerDown', 100, 0, 'touch')
    expect(slider()).toHaveValue('900')
    at('pointerMove', 110, 40, 'touch')
    at('pointerCancel', 110, 80, 'touch')
    expect(slider()).toHaveValue('900')
    // A tap.
    at('pointerDown', 250, 0, 'touch')
    at('pointerUp', 250, 0, 'touch')
    expect(slider()).toHaveValue('300')
    // Sideways.
    at('pointerDown', 250, 0, 'touch')
    at('pointerMove', 400, 2, 'touch')
    expect(slider()).toHaveValue('600')
  })

  it('is moved by a part name in the list, which marks the current part', () => {
    render(<Page />)
    expect(screen.getByRole('button', { name: 'Warm up' })).toHaveAttribute('aria-current', 'true')
    press('Cool down')
    expect(light()).toHaveTextContent('Cool down')
    expect(screen.getByRole('button', { name: 'Cool down' })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: 'Warm up' })).not.toHaveAttribute('aria-current')
  })
})

describe('the keys and the moves around them', () => {
  it.each(['altKey', 'ctrlKey', 'metaKey'])('leaves an arrow with %s to the browser', (modifier) => {
    render(<Page />)
    expect(fireEvent.keyDown(slider(), { key: 'ArrowRight', [modifier]: true })).toBe(true)
    expect(slider()).toHaveValue('0')
  })

  it.each<[boolean, string]>([
    [false, 'smooth'],
    [true, 'auto'],
  ])('scrolls to the ride for a part, with reduced motion %s as %s', (reduced, behavior) => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduced && query.includes('reduced-motion'), addEventListener: () => undefined, removeEventListener: () => undefined }))
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView')
    render(<Page />)
    press('Climb')
    expect(scrolled).toHaveBeenCalledWith({ block: 'nearest', behavior })
  })

  it('keeps the place inside a new version that is shorter', () => {
    const view = render(<Page />)
    press('Cool down')
    const short: DraftSegment[] = [{ name: 'Short', kind: 'main', intervals: [interval(100, 3, 'Done')] }]
    view.rerender(<Page version="v2" segments={short} />)
    expect(light()).toHaveTextContent('0:01')
    expect(slider()).toHaveValue('99')
  })
})

describe("the light's colour", () => {
  it('changes at most three times a second while the place moves fast', async () => {
    const zones = [1, 5, 3, 7, 2, 4]
    const sprints: DraftSegment[] = [{ name: 'Sprints', kind: 'main', intervals: Array.from({ length: 120 }, (_, i) => interval(10, zones[i % zones.length]!, 'Go')) }]
    render(<Page segments={sprints} />)
    const colour = () => light().getAttribute('data-zone')
    let shown = colour()
    const changes: number[] = []
    for (let step = 0; step < 100; step += 1) {
      fireEvent.keyDown(slider(), { key: 'ArrowRight' })
      await pass(20)
      if (colour() !== shown) changes.push(performance.now())
      shown = colour()
    }
    expect(changes.length).toBeGreaterThan(3)
    for (const from of changes) expect(changes.filter((at) => at >= from && at < from + 1000).length).toBeLessThanOrEqual(3)
    // Once the place rests, the colour is its zone's.
    await pass(500)
    expect(colour()).toBe(String(zones[100 % zones.length]))
  })
})

describe('Rehearse', () => {
  it('runs the class past in about a minute, pauses, and starts again from the start at the end', async () => {
    render(<Page />)
    press('Rehearse')
    await pass(30_000)
    expect(Number.parseFloat(screen.getByTestId('ride-head').getAttribute('x') ?? '')).toBeCloseTo(50, 0)
    press('Pause')
    await pass(10_000)
    expect(light()).toHaveTextContent('Climb')
    press('Rehearse')
    await pass(31_000)
    expect(screen.getByRole('button', { name: 'Rehearse' })).toBeInTheDocument()
    expect(slider()).toHaveValue('1199')
    press('Rehearse')
    expect(slider()).toHaveValue('0')
  })

  it('keeps the slider still while it runs, so that nothing is read out', async () => {
    render(<Page />)
    press('Rehearse')
    await pass(30_000)
    expect(slider()).toHaveAttribute('aria-valuetext', 'Rehearsing the class')
    expect(slider()).toHaveValue('0')
    press('Pause')
    expect(slider().getAttribute('aria-valuetext')).toContain('10:0')
  })

  it('stops when the user takes the place', async () => {
    render(<Page />)
    press('Rehearse')
    await pass(1000)
    press('Cool down')
    await pass(5000)
    expect(screen.getByRole('button', { name: 'Rehearse' })).toBeInTheDocument()
    expect(slider()).toHaveValue('900')
  })

  it('stops when the page is hidden or another version is shown, and keeps its place', async () => {
    const view = render(<Page />)
    press('Rehearse')
    fireEvent(window, new Event('pagehide'))
    expect(screen.getByRole('button', { name: 'Rehearse' })).toBeInTheDocument()
    press('Rehearse')
    await pass(20_000)
    view.rerender(<Page version="v2" />)
    expect(screen.getByRole('button', { name: 'Rehearse' })).toBeInTheDocument()
    const held = (slider() as HTMLInputElement).value
    expect(Number(held)).toBeGreaterThan(300)
    await pass(5000)
    expect(slider()).toHaveValue(held)
  })

  it('steps from interval to interval with reduced motion', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion'), addEventListener: () => undefined, removeEventListener: () => undefined }))
    render(<Page />)
    press('Rehearse')
    await pass(STEP_MS - 100)
    expect(light()).toHaveTextContent('Warm up')
    await pass(200)
    expect(light()).toHaveTextContent('Climb')
    expect(screen.getByTestId('ride-head')).toHaveAttribute('x', '25%')
    await pass(STEP_MS * 2)
    expect(screen.getByRole('button', { name: 'Rehearse' })).toBeInTheDocument()
  })
})

describe('Hear the beat', () => {
  const beat = () => screen.getByRole('button', { name: /the beat|Sound/ })

  it('is off until pressed, then clicks at the tempo, and asks for nothing', async () => {
    render(<Page />)
    expect(beat()).toHaveAttribute('aria-pressed', 'false')
    expect(FakeAudio.made).toHaveLength(0)
    press('Hear the beat')
    await pass(2000)
    const [audio] = FakeAudio.made
    const gaps = audio!.clicks.slice(1).map((at, i) => at - audio!.clicks[i]!)
    expect(audio!.clicks.length).toBeGreaterThanOrEqual(3)
    for (const gap of gaps) expect(gap).toBeCloseTo(60 / 118, 5)
    expect(beat()).toHaveAttribute('aria-pressed', 'true')
    press('Stop the beat')
    expect(audio!.closed).toBe(true)
    const count = audio!.clicks.length
    await pass(2000)
    expect(audio!.clicks).toHaveLength(count)
    expect(request).not.toHaveBeenCalled()
  })

  it.each<[string, () => void]>([
    ['leaving the page', () => fireEvent(window, new Event('pagehide'))],
    [
      'hiding the page',
      () => {
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
        fireEvent(document, new Event('visibilitychange'))
      },
    ],
  ])('stops on %s', async (_, leave) => {
    render(<Page />)
    press('Hear the beat')
    await pass(500)
    act(leave)
    expect(FakeAudio.made[0]!.closed).toBe(true)
    expect(beat()).toHaveAttribute('aria-pressed', 'false')
  })

  it('stops when the class page goes', async () => {
    const view = render(<Page />)
    press('Hear the beat')
    await pass(500)
    view.unmount()
    expect(FakeAudio.made[0]!.closed).toBe(true)
  })

  it('says so when the browser refuses sound', async () => {
    FakeAudio.refuses = true
    render(<Page />)
    press('Hear the beat')
    await pass(100)
    expect(beat()).toHaveTextContent('Sound is blocked')
    expect(beat()).toHaveAttribute('aria-pressed', 'false')
    expect(FakeAudio.made[0]!.closed).toBe(true)
    expect(FakeAudio.made[0]!.clicks).toEqual([])
  })

  it('says so when the browser never answers', async () => {
    vi.spyOn(FakeAudio.prototype, 'resume').mockReturnValue(new Promise(() => undefined))
    render(<Page />)
    press('Hear the beat')
    await pass(1100)
    expect(beat()).toHaveTextContent('Sound is blocked')
    expect(FakeAudio.made[0]!.closed).toBe(true)
  })

  it('is off again when the system takes the sound away', async () => {
    render(<Page />)
    press('Hear the beat')
    await pass(500)
    FakeAudio.made[0]!.state = 'interrupted'
    await pass(100)
    expect(beat()).toHaveAttribute('aria-pressed', 'false')
    expect(FakeAudio.made[0]!.closed).toBe(true)
  })

  it('says so when there is no Web Audio', () => {
    vi.stubGlobal('AudioContext', undefined)
    render(<Page />)
    press('Hear the beat')
    expect(beat()).toHaveTextContent('Sound is blocked')
  })

  it.each<[string, Song[] | null]>([
    ['no songs', null],
    ['an unknown tempo', [{ ...SONGS[0]!, bpm: 0 }]],
  ])('is not offered with %s', (_, songs) => {
    render(<Page songs={songs} />)
    expect(screen.queryByRole('button', { name: /the beat/ })).toBeNull()
  })
})
