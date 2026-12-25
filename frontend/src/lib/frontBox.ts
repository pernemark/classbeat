/** Marks the front page's box (#1663), so that what replaces it can find what a visitor has written. */
export const FRONT_BOX = 'data-front-box'

/** The words in the front page's box, or nothing when it is not on the page. */
export function frontBoxWords(): string {
  if (typeof document === 'undefined') return ''
  return document.querySelector<HTMLTextAreaElement>(`[${FRONT_BOX}]`)?.value ?? ''
}
