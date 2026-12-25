import { useT } from '../../i18n/I18n'
import { cn } from '../../lib/cn'
import { useResolvedTheme } from '../../theme/useResolvedTheme'
import {
  FORMATS,
  fileUrl,
  largest,
  resolveSlot,
  srcSet,
  type SlotId,
} from './imageSlots'

interface Props {
  slot: SlotId
  /** The `sizes` attribute: how wide the picture is drawn, so the browser picks a file. */
  sizes: string
  /** Sizes and places the box the picture fills (the picture covers it). */
  className?: string
}

/**
 * One slot as a `<picture>`: AVIF, then WebP, then JPEG; lazy, so it waits until it is near the screen;
 * width and height set so nothing shifts; the theme's picture, or none (`resolveSlot`).
 * Decorative slots get an empty alt and are hidden from assistive technology.
 */
export function SlotPicture({ slot, sizes, className }: Props) {
  const theme = useResolvedTheme()
  // The build-time prerender does not know the saved theme, and the browser starts fetching images
  // before any script runs. So it writes both themes' pictures, lazy, and the style sheet shows the
  // one `data-theme` names: a hidden lazy image is never requested, so no wrong-theme file is.
  if (typeof document === 'undefined') {
    return (
      <>
        {THEMES.map((each) => (
          <Picture key={each} slot={slot} theme={each} sizes={sizes} className={className} forTheme={each} />
        ))}
      </>
    )
  }
  return <Picture slot={slot} theme={theme} sizes={sizes} className={className} />
}

const THEMES = ['dark', 'light'] as const

function Picture({ slot, theme, sizes, className, forTheme }: Props & { theme: 'dark' | 'light'; forTheme?: 'dark' | 'light' }) {
  const t = useT()
  const found = resolveSlot(slot, theme)
  if (!found) return null
  const { set, dimmed, alt } = found
  const [width, height] = largest(set)
    return (
    <div className={cn('slot', dimmed && 'slot--dim', className)} data-slot={slot} data-for={forTheme}>
      <picture>
        {FORMATS.map(({ ext, type }) => (
          <source key={ext} type={type} srcSet={srcSet(set, ext)} sizes={sizes} />
        ))}
        <img
          src={fileUrl(set, width, 'jpg')}
          width={width}
          height={height}
          alt={alt === null ? '' : t(alt)}
          aria-hidden={alt === null ? true : undefined}
          loading="lazy"
          decoding="async"
        />
      </picture>
    </div>
  )
}
