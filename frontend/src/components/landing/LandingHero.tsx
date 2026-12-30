import { useRef } from 'react'
import { useT } from '../../i18n/I18n'
import { FRONT_BOX } from '../../lib/frontBox'
import { MAX_REQUEST } from '../../lib/startRequest'
import { Link } from '../../router/Router'
import { TextArea } from '../newclass/inputs'
import { BriefFrame, BRIEF_AREA } from '../start/BriefFrame'
import { ReadWords } from '../start/ReadWords'
import { StartRide } from '../start/StartRide'
import { useSketchWith } from '../start/useSketchWith'
import { useWordsEditWith } from '../start/useWordsEditWith'
import { Button } from '../ui/button'
import { useFrontBox } from './useFrontBox'
import { useReader } from './useReader'

/**
 * The Landing's first screen (ADR 0043 sections 2 and 6, #1663): the start page's box, and under it the
 * ride that the words draw, large, off both edges of the screen (hero.css). Everything is read in the
 * browser: nothing here makes a request. With no words it is the prerendered page, still.
 */
export function LandingHero() {
  const t = useT()
  const box = useRef<HTMLTextAreaElement>(null)
  const { words, setWords, waiting, forget } = useFrontBox(box)
  // No plan and no sport select here: the words alone decide, as they first do on the start page.
  const { reader, focused, keyed } = useReader()
  const sketch = useSketchWith(reader, words, reader?.sportHint(words) ?? 'cycling', null)
  const edit = useWordsEditWith(reader, words, box, setWords)
  return (
    <section className="hero" aria-labelledby="landing-title">
      <div className="hero__text mx-auto flex w-full max-w-5xl flex-col gap-3 px-4">
        <h1 id="landing-title" className="hero__title m-0 font-display text-4xl">
          {t('landing.title')}
        </h1>
        <p className="hero__lead m-0 max-w-prose text-lg text-muted">{t('landing.lead')}</p>
        <BriefFrame>
          {/* Not kept by the browser's own form memory either (`autoComplete`): the next person starts empty.
              No `name` and no form around it, so nothing can put the words in a URL. */}
          <TextArea
            ref={box}
            label={t('start.prompt.label')}
            placeholder={t('start.prompt.placeholder')}
            rows={3}
            maxLength={MAX_REQUEST}
            autoComplete="off"
            value={words}
            className={BRIEF_AREA}
            {...{ [FRONT_BOX]: '' }}
            onFocus={focused}
            onChange={(e) => {
              keyed()
              setWords(e.target.value)
            }}
          />
        </BriefFrame>
        <ReadWords sketch={sketch} edit={edit} maxMinutes={null} />
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          <Button asChild className="min-h-14 px-8 text-[1.0625rem] font-bold sm:shrink-0">
            <Link to="/signup" data-screen-only="">{t('landing.box.join')}</Link>
          </Button>
          <div className="flex max-w-prose flex-col gap-1 text-[0.875rem] text-muted">
            <p className="m-0">{t('landing.box.note')}</p>
            {waiting ? (
              <p className="m-0 flex flex-wrap items-center gap-x-2" data-testid="words-waiting">
                {t('landing.box.waiting')}
                <button
                  type="button"
                  data-screen-only=""
                  onClick={forget}
                  className="inline-flex min-h-11 cursor-pointer items-center border-0 bg-transparent p-0 text-[0.875rem] font-semibold text-text underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  {t('landing.box.forget')}
                </button>
              </p>
            ) : null}
          </div>
        </div>
      </div>
      <div className="hero__ride">
        <StartRide sketch={sketch} edit={edit} maxMinutes={null} fill />
      </div>
    </section>
  )
}
