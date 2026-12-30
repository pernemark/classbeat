import { useState } from 'react'

/**
 * What an input of the editor holds: the draft's `value`, until the user types. A new draft (an edit whose
 * answer came late, an undo) then takes the input over only when nothing in it is unsent, so what was typed
 * while an answer was awaited is still there. Call `sent` with the press that sends it.
 */
export function useTyped(value: string): { text: string; type: (text: string) => void; sent: () => void } {
  const [held, setHeld] = useState<{ value: string; text: string; sent: string | null }>({ value, text: value, sent: null })
  if (held.value !== value) {
    const unsent = held.text !== held.value && held.text !== held.sent
    setHeld({ value, text: unsent ? held.text : value, sent: null })
  }
  return {
    text: held.text,
    type: (text) => {
      setHeld((was) => ({ ...was, text }))
    },
    sent: () => {
      setHeld((was) => ({ ...was, sent: was.text }))
    },
  }
}
