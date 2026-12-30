import { useState, type ReactNode } from 'react'

/**
 * Around the class's parts: once the page has watched a song search, the titles of the list that
 * then arrives are shown one after another (motion-app.css, #1665). A list read on a plain visit
 * is simply there.
 */
export function ArrivingSongs({ working, children }: { working: boolean; children: ReactNode }) {
  const [watched, setWatched] = useState(working)
  if (working && !watched) setWatched(true)
  return <div className={watched && !working ? 'songs-arrive contents' : 'contents'}>{children}</div>
}
