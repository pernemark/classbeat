import { listening } from './client'
import type { Listener } from './deadline'

// The account's language (ADR 0023; backend/src/classbeat/auth/locale_routes.py). `null` follows
// the browser.
export async function setAccountLocale(locale: string | null, listener: Listener): Promise<void> {
  await listening('PUT', '/api/account/locale', listener, { body: { locale } })
}
