import { object, text } from './decode'

/** Who a sign-in signed in, as its own answer says; the browser may hold another session (`sessionWrites.ts`). */
export interface SignedIn {
  id: string
  role: string
}

export function signedInOf(answer: unknown): SignedIn {
  const body = object(answer, 'sign-in')
  return { id: text(body, 'id'), role: text(body, 'role') }
}
