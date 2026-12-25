import { useCallback, useEffect, useRef, useState } from 'react'
import { beatsDue } from '../../lib/ride/beat_calc'

// A click made in the browser at the song's tempo (ADR 0043 section 4): no recording is played and
// nothing is requested.

const POLL_MS = 50
const AHEAD_SEC = 0.15
/** A browser that refuses sound may leave `resume` waiting for ever. */
const RESUME_MS = 1000

function click(audio: AudioContext, at: number): void {
  const tone = audio.createOscillator()
  const gain = audio.createGain()
  tone.frequency.value = 1200
  gain.gain.setValueAtTime(0.3, at)
  gain.gain.exponentialRampToValueAtTime(0.001, at + 0.05)
  tone.connect(gain).connect(audio.destination)
  tone.start(at)
  tone.stop(at + 0.06)
}

export type BeatState = 'off' | 'on' | 'refused'

export function useBeat(bpm: number | null): { state: BeatState; press: () => void; stop: () => void } {
  const [state, setState] = useState<BeatState>('off')
  const tempo = useRef(bpm)
  /** Ends what runs or starts; replaced by every press. */
  const end = useRef<(() => void) | null>(null)
  useEffect(() => {
    tempo.current = bpm
  }, [bpm])

  const release = useCallback(() => {
    end.current?.()
    end.current = null
  }, [])
  const stop = useCallback(() => {
    release()
    setState((s) => (s === 'on' ? 'off' : s))
  }, [release])
  useEffect(() => release, [release])

  const press = useCallback(() => {
    if (end.current !== null) {
      stop()
      return
    }
    const refuse = () => {
      release()
      setState('refused')
    }
    let audio: AudioContext
    try {
      audio = new AudioContext()
    } catch {
      setState('refused')
      return
    }
    let over = false
    let poll: number | undefined
    const late = window.setTimeout(refuse, RESUME_MS)
    end.current = () => {
      over = true
      window.clearTimeout(late)
      window.clearInterval(poll)
      void audio.close().catch(() => undefined)
    }
    setState('on')
    audio.resume().then(() => {
      if (over) return
      if (audio.state !== 'running') {
        refuse()
        return
      }
      window.clearTimeout(late)
      let next = audio.currentTime + 0.05
      poll = window.setInterval(() => {
        // Taken away by the system (a call, another app): the button no longer says it beats.
        if (audio.state !== 'running') {
          stop()
          return
        }
        const due = beatsDue(Math.max(next, audio.currentTime), audio.currentTime + AHEAD_SEC, tempo.current ?? 0)
        next = due.next
        for (const at of due.times) click(audio, at)
      }, POLL_MS)
    }, () => {
      if (!over) refuse()
    })
  }, [release, stop])

  return { state, press, stop }
}
