import { useT } from '../../i18n/I18n'
import { TOUCH } from './touch'
import type { WordsEdit } from './useWordsEdit'

const GENRES = ['house', 'pop', 'rock'] as const

const CHOICE =
  `${TOUCH} inline-flex min-h-9 cursor-pointer items-center edge-control rounded-md bg-bg px-2 text-[0.875rem] sm:px-3 sm:text-[0.9375rem] font-semibold text-text hover:bg-raised focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus`

/**
 * "Which music?" (#1662): asked while neither the words nor the attached music name any, never assumed,
 * and in the way of nothing. A genre is written into the words. "No music" is the screen's own choice
 * (`onNone`, shown where it is made): typed words are never read as one (#1137).
 */
export function MusicAsk({ edit, saidNone, onNone }: { edit: WordsEdit; saidNone: boolean; onNone?: () => void }) {
  const t = useT()
  // Words that say "no music" ask for no genre; without the choice (running) there is nothing to add.
  if (saidNone && onNone === undefined) return null
  return (
    <div role="group" data-screen-only="" aria-label={t(saidNone ? 'start.music.saidNone' : 'start.music.ask')} className="flex flex-wrap items-center gap-x-1.5 gap-y-2" data-testid="music-ask">
      <span aria-hidden="true" className="text-[0.875rem] font-semibold text-text">
        {t(saidNone ? 'start.music.saidNone' : 'start.music.short')}
      </span>
      {saidNone
        ? null
        : GENRES.map((genre) => (
            <button
              key={genre}
              type="button"
              className={CHOICE}
              onClick={() => {
                edit.correct('music', genre)
              }}
            >
              {t(`start.music.${genre}`)}
            </button>
          ))}
      {onNone === undefined ? null : (
        <button
          type="button"
          className={CHOICE}
          onClick={() => {
            onNone()
            edit.chose('music')
          }}
        >
          {t('music.none')}
        </button>
      )}
    </div>
  )
}
