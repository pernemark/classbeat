/* Applies the theme before first paint (ADR 0043 section 2): the saved choice, else the device's
   (`system`). Storage may throw. */
;(function () {
  var theme = 'system'
  try {
    var saved = window.localStorage.getItem('cb-theme')
    if (saved === 'light' || saved === 'system' || saved === 'dark') theme = saved
  } catch {
    /* storage blocked: follow the device */
  }
  document.documentElement.setAttribute('data-theme', theme)
})()
