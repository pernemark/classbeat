import type { CatalogueKey } from '../../i18n/en'
import type { TFunction } from '../../i18n/t'
import type { Value } from '../../lib/rideCorrect'
import type { Field, Listed } from '../../lib/rideListed'
import { MAX_COUNT } from '../../lib/rideLimits'
import type { PartKind } from '../../lib/rideWords'

// The words for what was read, and what each value can be changed to (#1662). Pure.

const COUNTS: Partial<Record<Field, [counted: CatalogueKey, none: CatalogueKey]>> = {
  climbs: ['start.read.climbs', 'start.read.climbsNone'],
  sprints: ['start.read.sprints', 'start.read.sprintsNone'],
  intervals: ['start.read.intervals', 'start.read.intervalsNone'],
}

export function readLabel(t: TFunction, { field, value }: Listed): string {
  const counts = COUNTS[field]
  if (counts !== undefined) {
    const [counted, none] = counts
    return value === 0 ? t(none) : t(counted, { count: Number(value) })
  }
  switch (field) {
    case 'length':
      return t('start.read.minutes', { count: Number(value) })
    case 'effort':
      return t(value === 'easy' ? 'start.read.easy' : value === 'hard' ? 'start.read.hard' : 'start.read.moderate')
    case 'finish':
      return t('start.read.finish')
    case 'build':
      return t('start.read.build')
    case 'steady':
      return t('start.read.steady')
    case 'sport':
      return t('newclass.sport.running')
    default:
      return t('start.read.musicNamed')
  }
}

export interface Choice {
  /** What the words should then say; null takes it out. */
  value: Value
  label: string
}

const LENGTHS = [30, 45, 60, 90]

/** The one or two taps (#1662): a few other values, and for what was read a way to take it out. */
export function choices(t: TFunction, item: Listed, assumed: boolean, maxMinutes: number | null): Choice[] {
  const { field, value } = item
  const as = (next: number | string): Choice => ({ value: next, label: readLabel(t, { field, value: next }) })
  const remove: Choice = { value: null, label: t('start.read.remove') }
  if (field === 'length') {
    return LENGTHS.filter((n) => (assumed || n !== value) && (maxMinutes === null || n <= maxMinutes)).map(as)
  }
  if (COUNTS[field] !== undefined) {
    const n = Number(value)
    const near = n === 0 ? [1, 2, 3] : [n - 1, n, n + 1, 0]
    return [...new Set(near)].filter((next) => next >= 0 && next <= MAX_COUNT[field as PartKind] && (assumed || next !== value)).map(as)
  }
  if (field === 'effort') return ['easy', 'moderate', 'hard'].filter((next) => assumed || next !== value).map(as)
  if (field === 'sport') return [{ value: 'cycling', label: t('newclass.sport.cycling') }]
  // another kind of music is one tap; "No music" is the screen's own choice (the music question)
  if (field === 'music') return (['house', 'pop', 'rock'] as const).map((genre) => ({ value: genre, label: t(`start.music.${genre}`) }))
  return [remove]
}
