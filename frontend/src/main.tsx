import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/archivo/wdth.css'
import { App } from './App'
import { I18nProvider } from './i18n/I18n'
import { installChunkReload } from './lib/chunkReload'
import { frontBoxWords } from './lib/frontBox'
import { carryWords, sweepWords } from './lib/waitingWords'
import { awaitCatalogue } from './takeover'
import { applyTheme, readTheme } from './theme/theme'
import './styles/tokens.css'
import './styles/tailwind.css'
import './styles/app.css'
import './styles/imagery.css'
import './styles/hero.css'
import './styles/forms.css'
import './styles/captcha.css'
import './styles/classes.css'
import './styles/type.css'
import './styles/motion.css'
import './styles/motion-app.css'
import './styles/forced.css'
import './styles/motion-feedback.css'
import './styles/motion-class.css'
import './styles/class-bar.css'
import './styles/print.css'

// theme-init.js sets the theme before first paint; this keeps it if that script was blocked.
applyTheme(readTheme())
// Words of the front page that are more than a day old go now (ADR 0043 section 6).
sweepWords()
// A page chunk whose load failed reloads the page once rather than leaving it blank.
installChunkReload({
  target: window,
  storage: () => window.sessionStorage,
  reload: () => {
    window.location.reload()
  },
  now: () => Date.now(),
  // The one reload that can meet the front page's box is a language that did not load: the words go along.
  save: () => {
    const words = frontBoxWords()
    return () => {
      carryWords(words)
    }
  },
})

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element in index.html')
const rootElement: HTMLElement = root

// A prerendered page is replaced with createRoot, not hydrated, once its catalogue is there.
// If waiting fails for any reason the app still starts, in English, rather than leaving the
// prerendered page without a client.
function start() {
  createRoot(rootElement).render(
    <StrictMode>
      <I18nProvider>
        <App />
      </I18nProvider>
    </StrictMode>,
  )
}

awaitCatalogue(root, window.location.pathname).then(start, start)
