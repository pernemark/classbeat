import { Component, useEffect, useState, type ReactNode } from 'react'
import { useT } from '../i18n/I18n'
import { isChunkFailure, isReloading } from '../lib/chunkReload'
import { reloadPage } from '../lib/reloadPage'
import { useRouter } from '../router/Router'
import { ReadFailed } from './ReadFailed'

/**
 * Takes the place of a page part whose chunk did not load, so that the page is never blank (#1663). The page
 * reloads by itself the first time (`lib/chunkReload`); when it does not, this says so and offers it. Any other
 * error passes through as before.
 */
export function ChunkBoundary({ children }: { children: ReactNode }) {
  const { path } = useRouter()
  return <Boundary place={path}>{children}</Boundary>
}

interface Props {
  place: string
  children: ReactNode
}

class Boundary extends Component<Props, { error: unknown; failed: boolean }> {
  state = { error: null as unknown, failed: false }

  static getDerivedStateFromError(error: unknown) {
    return { error, failed: true }
  }

  componentDidUpdate(before: Props) {
    if (this.state.failed && before.place !== this.props.place) this.setState({ error: null, failed: false })
  }

  render() {
    if (!this.state.failed) return this.props.children
    if (!isChunkFailure(this.state.error)) throw this.state.error
    return <NotLoaded />
  }
}

function NotLoaded() {
  const t = useT()
  // Whether the page reloads by itself is decided right after the failure: until then only "Loading".
  const [stays, setStays] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => {
      setStays(!isReloading())
    }, 50)
    return () => {
      clearTimeout(timer)
    }
  }, [])
  return stays ? <ReadFailed failure="failed" onRetry={reloadPage} /> : <p className="m-0 text-muted">{t('common.loading')}</p>
}
