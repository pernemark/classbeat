import { useMediaQuery } from './useMediaQuery'

/** The width the class page puts the chat beside the class from: Tailwind's `lg`, in its own unit. */
const QUERY = '(min-width: 64rem)'

/**
 * Whether the class page shows two columns. Its one primary button is then in the title line, and in
 * the bottom bar otherwise; it is rendered in one of the two, so it is one button to a screen reader.
 */
export function useTwoColumns(): boolean {
  return useMediaQuery(QUERY)
}
