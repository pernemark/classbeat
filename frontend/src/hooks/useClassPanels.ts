import { useState } from 'react'
import type { WorkspaceTab } from '../components/classes/Workspace'
import { CHANGE_SONGS_ID } from '../components/songs/ChangeSongs'
import { useGoToPanel } from './useGoToPanel'

/** The class page's two tabs and the ways between its panels. */
export function useClassPanels(first: WorkspaceTab) {
  const [tab, setTab] = useState(first)
  const goTo = useGoToPanel(tab, setTab)
  /** A change asked for in the chat instead of on the ride: a new object each time (`ChatPanel`). */
  const [asked, setAsked] = useState<{ text: string } | null>(null)
  return {
    tab,
    setTab,
    goTo,
    toSongs: () => {
      goTo(CHANGE_SONGS_ID)
    },
    asked,
    ask: (text: string) => {
      setAsked({ text })
      setTab('chat')
    },
  }
}
