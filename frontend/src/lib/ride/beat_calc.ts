// When the clicks of a beat fall, on the audio clock (seconds). Pure.

/** The clicks from `next` up to `until` at `bpm`, and where the one after them falls. */
export function beatsDue(next: number, until: number, bpm: number): { times: number[]; next: number } {
  const times: number[] = []
  if (!(bpm > 0)) return { times, next: until }
  let at = next
  while (at < until) {
    times.push(at)
    at += 60 / bpm
  }
  return { times, next: at }
}
