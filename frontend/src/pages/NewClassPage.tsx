import { useEffect, useMemo, useState } from 'react'
import { useT } from '../i18n/I18n'
import { SourceGate } from '../components/newclass/SourceGate'
import { ComposerScreen, withoutMowlSource } from '../components/start/ComposerScreen'
import type { Handed } from '../components/start/handed'
import { StartScreen } from '../components/start/StartScreen'
import { RequireAuth } from '../components/RequireAuth'
import { forgetExample, recallExample, rememberExample, validExample } from '../lib/exampleHandoff'
import { forgetWords, recallWords } from '../lib/waitingWords'
import { useQuery } from '../router/Router'

/**
 * `/classes/new`: the composer with the `composer_flow` flag on (ADR 0038 section 10.1), else the free-text start
 * screen. The form with every setting is `/classes/new/advanced`.
 */
export function NewClassPage() {
  const t = useT()
  const fromLink = validExample(useQuery().get('example'))
  // The link wins; else a slug kept for a day by sign-up or the MOWL connection (PP6). Unknown values are ignored.
  // `recallExample` only reads, so render has no side effect; an expired entry is removed in the effect below.
  const kept = useMemo(() => (fromLink === null ? recallExample() : null), [fromLink])
  // The front page's words (#1663), read once for this page. They fill the box and start nothing. An example the
  // instructor has just asked for by its link goes first; the words then stay kept for their day.
  const [words] = useState(() => recallWords())
  const example = fromLink ?? (words === null ? kept : null)
  const handed = useMemo<Handed | null>(
    () => (example !== null ? { from: 'example', slug: example } : words !== null ? { from: 'words', text: words } : null),
    [example, words],
  )
  useEffect(() => {
    // Kept while the MOWL connection or the sources are missing; the start screen removes it when it uses it.
    if (fromLink !== null) rememberExample(fromLink)
    else if (kept === null) forgetExample()
  }, [fromLink, kept])
  useEffect(() => {
    if (words === null) forgetWords() // too old, or not words: gone
  }, [words])
  return (
    <RequireAuth>
      <div className="mx-auto -mt-10 flex w-full max-w-6xl flex-col gap-4 sm:-mt-3 lg:-mt-6">
        <header className="flex flex-col gap-2">
          <h1 className="m-0 font-display text-4xl font-extrabold leading-none sm:text-5xl">{t('newclass.title')}</h1>
          <p className="m-0 max-w-[32.5rem] text-[0.9375rem] leading-normal text-muted sm:text-[1.0625rem] lg:max-w-none">{t('start.hero.intro')}</p>
        </header>
        <SourceGate withoutMowl={({ songs }) => <ComposerScreen source={withoutMowlSource(songs)} handed={handed} />}>
          {(source) =>
            source.composerFlow ? (
              <ComposerScreen source={source} handed={handed} />
            ) : (
              <StartScreen source={source} handed={handed} />
            )
          }
        </SourceGate>
      </div>
    </RequireAuth>
  )
}
