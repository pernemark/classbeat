import { useT } from '../../i18n/I18n'
import { Link } from '../../router/Router'
import { Logo } from '../Logo'

export function BrandLink({ compact }: { compact?: boolean }) {
  const t = useT()
  return (
    <Link to="/" className="brand-link inline-flex shrink-0 whitespace-nowrap min-h-11 items-center gap-2.5 text-text no-underline" aria-label={t('shell.brandHome')}>
      <Logo />
      {compact ? null : <span className="font-display text-xl max-sm:text-[min(1.625rem,8.5vw)]!">classbeat</span>}
    </Link>
  )
}
