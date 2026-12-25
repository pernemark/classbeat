import { NoAnswerError } from '../api/deadline'
import { useLook } from '../hooks/useLook'
import { useSession } from './SessionContext'

export type { Look } from '../hooks/useLook'

/** `useLook` for a sign-in, a sign-out or another write that shows in the session. */
export function useSessionLook<V extends string>() {
  const { refresh } = useSession()
  return useLook<Awaited<ReturnType<typeof readKnown>>, V>(() => readKnown(refresh))
}

async function readKnown(refresh: ReturnType<typeof useSession>['refresh']) {
  const seen = await refresh()
  if (seen === null) throw new NoAnswerError()
  return seen
}
