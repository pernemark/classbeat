import { Plus } from 'lucide-react'
import { useT } from '../../i18n/I18n'
import { Link } from '../../router/Router'
import { Button } from '../ui/button'

/**
 * Home's one "Design a class" action, large and on the page's ground (ADR 0043 section 2). The top
 * bar already has New class from 640 px, so there the button is outlined; on a phone it is primary.
 */
export function HomeHero() {
  const t = useT()
  return (
    <section aria-label={t('home.design.button')} className="flex flex-col">
      <Button
        asChild
        className="min-h-14 w-full px-8 text-[1.0625rem] font-bold sm:w-fit sm:border-edge sm:bg-bg sm:text-text sm:hover:bg-raised"
      >
        <Link to="/classes/new">
          <Plus aria-hidden="true" size={18} strokeWidth={2.5} />
          {t('home.design.button')}
        </Link>
      </Button>
    </section>
  )
}
