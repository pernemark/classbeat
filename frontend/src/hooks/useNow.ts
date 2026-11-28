import { useEffect, useState } from 'react'

/** The current time (ms), refreshed every `everyMs` while `running`; frozen when it is not. */
export function useNow(everyMs: number, running = true): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => {
      setNow(Date.now())
    }, everyMs)
    return () => {
      clearInterval(timer)
    }
  }, [everyMs, running])
  return now
}
