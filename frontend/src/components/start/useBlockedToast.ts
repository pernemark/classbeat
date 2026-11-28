import { useEffect, useRef } from 'react'
import { useT } from '../../i18n/I18n'
import { useRouter } from '../../router/Router'
import { toast } from '../ui/toast'
import type { SpotifyGate } from './spotifyGate'

const TOAST_ID = 'design-blocked'
const SHOWN_MS = 12_000

/**
 * "Design my class" is disabled because the instructor has something to do (owner, 2026-11-28): say what is
 * wrong and offer the way to fix it in a toast, once per reason (one toast id, so it never stacks), and take it
 * away when the reason is gone or the page closes. The page keeps its own line next to the music as well.
 */
export function useBlockedToast(gate: SpotifyGate | null): void {
  const t = useT()
  const { navigate } = useRouter()
  const need = gate?.blocking === true ? gate.need : null
  // The reason last shown: a new `t` or `navigate` identity must not show the same toast again.
  const shown = useRef<SpotifyGate['need'] | null>(null)

  useEffect(() => {
    if (need === shown.current) return
    shown.current = need
    if (need === null) {
      toast.dismiss(TOAST_ID)
      return
    }
    const message =
      need === 'connect' ? t('start.blocked.connect') : need === 'consent' ? t('start.blocked.consent') : t('start.spotify.unavailable')
    const action =
      need === 'unavailable'
        ? undefined
        : {
            label: need === 'connect' ? t('music.connectSpotify') : t('music.openSettings'),
            onClick: () => {
              navigate('/account/spotify')
            },
          }
    toast(message, { id: TOAST_ID, duration: SHOWN_MS, action })
  }, [need, t, navigate])

  useEffect(
    () => () => {
      toast.dismiss(TOAST_ID)
    },
    [],
  )
}
