import { useMediaQuery } from './useMediaQuery'

/** Under Tailwind's `lg`: the class page's header is then as short as it can be. */
export const NARROW_QUERY = '(max-width: 63.999rem)'

export function useNarrow(): boolean {
  return useMediaQuery(NARROW_QUERY)
}
