const MAIN_ID = 'main-content' // `AppShell`

/** How long an action that is over may take to switch its button on again. */
const ENABLED_WITHIN_MS = 1000

const isShut = (element: HTMLElement) => element.matches(':disabled') || element.closest('[inert]') !== null

/** The control that has the focus now, to go back to later. A busy button has lost it by then, so ask at the press. */
export function focusedControl(): HTMLElement | null {
  const held = document.activeElement
  if (!(held instanceof HTMLElement) || held === document.body || held.id === MAIN_ID) return null
  return held
}

/**
 * Gives the focus back when a prompt has closed. The button that asked (`to`) is often still off then: it gets
 * the focus once it is on again, and until then a dialog still open below has it, so Tab stays inside. When
 * `to` is gone or stays off, the focus goes to the main region, but only when the action is `over`: one that
 * goes on has its own notice, which takes a focus that nobody has. Never taken from where the user went meanwhile.
 * The page moves to show `to` only right after a cancel: not for one that goes on, nor once somebody has scrolled.
 */
export function returnFocus(to: HTMLElement | null, over: boolean): void {
  let rest: HTMLElement | null = null
  let scrolled = false
  const isFree = () => {
    const held = document.activeElement
    return held === null || held === document.body || held === rest || held.matches(':disabled')
  }
  /** Whether there is nothing more to wait for. */
  const settle = (last: boolean): boolean => {
    if (!isFree()) return true
    if (to?.isConnected === true && !isShut(to)) {
      to.focus({ preventScroll: !over || scrolled })
      return true
    }
    if (to?.isConnected === true && !last) return false
    if (over && rest === null) document.getElementById(MAIN_ID)?.focus({ preventScroll: true })
    return true
  }

  if (!isFree()) return
  if (to?.isConnected !== true || isShut(to)) {
    rest = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1) ?? null
    rest?.focus()
  }
  if (settle(false)) return
  const stop = () => {
    observer.disconnect()
    clearTimeout(timer)
    document.removeEventListener('focusin', look)
    document.removeEventListener('scroll', onScroll, true)
  }
  const onScroll = () => {
    scrolled = true
  }
  const look = () => {
    if (settle(false)) stop()
  }
  const observer = new MutationObserver(look)
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'inert'] })
  document.addEventListener('focusin', look)
  document.addEventListener('scroll', onScroll, true) // also of a box inside the page
  const timer = over
    ? setTimeout(() => {
        stop()
        settle(true)
      }, ENABLED_WITHIN_MS)
    : undefined
}
