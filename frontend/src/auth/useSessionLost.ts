import { useCallback } from 'react'
import { ApiError } from '../api/client'
import { useSession } from './SessionContext'

/**
 * For a write's `.catch`: a 401 is the server saying this session is over, so nothing of it stays on
 * screen (`RequireAuth` asks for a sign-in). The error is passed on: the write itself did not happen,
 * so the page must not go on as if it had ("Sign out everywhere" ended no other session).
 */
export function useSessionLost(): (error: unknown) => never {
  const { refresh, ended } = useSession()
  return useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.status === 401) {
        ended()
        void refresh()
      }
      throw error
    },
    [refresh, ended],
  )
}
