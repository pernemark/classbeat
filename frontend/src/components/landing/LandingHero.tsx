import { useT } from '../../i18n/I18n'
import { Link } from '../../router/Router'
import { MiniProfile } from '../classes/MiniProfile'
import { Button } from '../ui/button'
import { EXAMPLE_PROFILE } from './exampleClass'

/**
 * The Landing's first screen (ADR 0043 section 2): the title, the lead and the one button on plain
 * ground, and under them the example ride, large, off both edges of the screen (hero.css). A still
 * picture: the prerendered page and the live one are the same, with no motion to start again.
 */
export function LandingHero() {
  const t = useT()
  return (
    <section className="hero" aria-labelledby="landing-title">
      <div className="hero__text mx-auto flex w-full max-w-5xl flex-col gap-3 px-4 sm:gap-5">
        <p className="badge w-fit">
          <span className="pulse-dot" aria-hidden="true" />
          {t('landing.badge')}
        </p>
        <h1 id="landing-title" className="hero__title m-0 font-display text-4xl">
          {t('landing.title')}
        </h1>
        <p className="hero__lead m-0 max-w-prose text-lg text-muted">{t('landing.lead')}</p>
        <p className="m-0">
          <Button asChild>
            <Link to="/signup">{t('landing.signUp')}</Link>
          </Button>
        </p>
      </div>
      {/* A picture of the ride: the example class below says the same, with its name and its songs. */}
      <div className="hero__ride @container" aria-hidden="true">
        <MiniProfile profile={EXAMPLE_PROFILE} tall className="absolute inset-0 h-full rounded-none" />
      </div>
    </section>
  )
}
