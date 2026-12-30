// The limit on an `<audio>` element that was told to play and brings no sound (#1652). The element loads its
// clip by itself, so no request of ours has a deadline: when the connection brings nothing it reports
// `waiting` or `stalled` once, or nothing at all, and the page would say "starting" for ever.

/** What the guard reads of an element. */
interface Playing {
  readonly paused: boolean
  readonly currentTime: number
}

export class StallGuard {
  private timer: ReturnType<typeof setTimeout> | null = null
  private from = 0
  private readonly limitMs: number

  constructor(limitMs: number) {
    this.limitMs = limitMs
  }

  /** `el` was told to play, or says that it waits: `onStuck` unless it gets on within the limit or is paused. */
  arm(el: Playing, onStuck: () => void): void {
    this.clear()
    this.from = el.currentTime
    this.timer = setTimeout(() => {
      this.timer = null
      if (!el.paused) onStuck()
    }, this.limitMs)
  }

  /** What the element reported. */
  hear(type: string, el: Playing, onStuck: () => void): void {
    if (type === 'playing' || type === 'ended' || type === 'error') this.clear()
    else if (type === 'timeupdate') {
      if (el.currentTime > this.from) this.clear() // it plays; a seek reports its new place once, which is not sound
    } else if ((type === 'waiting' || type === 'stalled') && this.timer === null && !el.paused) this.arm(el, onStuck)
  }

  clear(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }
}
