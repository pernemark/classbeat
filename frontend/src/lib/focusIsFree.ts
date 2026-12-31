/** Nothing holds the focus, or only a button that was switched off while it waited. */
export function focusIsFree(): boolean {
  const held = document.activeElement
  return held === null || held === document.body || held.matches(':disabled')
}

/**
 * The page may move the focus by itself, for something the user did not just press: nobody types or stands on
 * a control, no text is selected and no dialog is open. Otherwise the next key would land where they did not aim.
 */
export function mayMoveFocus(): boolean {
  return focusIsFree() && document.getSelection()?.type !== 'Range' && document.querySelector('[role="dialog"], [role="menu"]') === null
}
