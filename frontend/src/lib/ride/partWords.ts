import { reasonKey } from '../../components/editor/reasons'
import type { CatalogueKey } from '../../i18n/en'
import { t } from '../../i18n/t'
import { clock } from '../workout'
import { viewOf, type PartBlock } from './part_model'
import { LENGTH_STEP, type Off, type Press } from './partEdit_policy'
import type { PartWish } from './wish_policy'

// The words of the controls under the ride: what a press does, what it did, why it is off, and the one
// sentence of a wish.

export interface PartNames {
  names: readonly string[]
  /** Where each part starts, in seconds. */
  starts: readonly number[]
}

export type Control = 'length' | 'effort' | 'standing' | 'song'

/** `30 seconds`, `1 minute`, `1 minute 30 seconds`. */
export function timeWords(sec: number): string {
  const [minutes, seconds] = [Math.floor(sec / 60), sec % 60]
  if (minutes === 0) return t('wish.seconds', { count: seconds })
  if (seconds === 0) return t('wish.minutes', { count: minutes })
  return t('wish.both', { minutes: t('wish.minutes', { count: minutes }), seconds: t('wish.seconds', { count: seconds }) })
}

/** What the button of a press says to a screen reader, and what a refusal names. */
export function pressName(press: Press, part: string): string {
  if (press.kind === 'length') return t(press.by === 1 ? 'part.longer' : 'part.shorter', { part })
  if (press.kind === 'effort') return t(press.by === 1 ? 'part.harder' : 'part.easier', { part })
  return `${part}: ${t(press.on ? 'wish.standing' : 'wish.seated')}`
}

/** Finds the control of a press under the ride (`PartControls`): `data-press`. */
export const pressId = (press: Press): string => (press.kind === 'standing' ? 'standing' : `${press.kind}${press.by === 1 ? '+' : '-'}`)

const WHY: Record<Off, CatalogueKey> = {
  short: 'part.no.short',
  nextShort: 'part.no.nextShort',
  long: 'part.no.long',
  locked: 'part.no.locked',
  ftp: 'part.no.ftp',
  top: 'part.no.top',
  bottom: 'part.no.bottom',
}

const NO: Record<Control, CatalogueKey> = { length: 'part.no.length', effort: 'part.no.effort', standing: 'part.no.standing', song: 'part.no.song' }

/** Why a control is off, by its name. `next` is the part after it. */
export function offText(control: Control, off: Off, next: string): string {
  return t(NO[control], { why: t(WHY[off], { next }) })
}

/** The server's refusal of an edit in words. */
export function refusalText(reason: string): string {
  return t(reason === 'class_length_out_of_tolerance' ? 'part.why.length' : reasonKey(reason))
}

const joined = (words: readonly string[]): string => words.reduce((first, second) => t('wish.and', { first, second }))

/** One sentence for each part a wish is about; a name the class has twice gets the part's start. */
export function wishSentence(wishes: readonly PartWish[], { names, starts }: PartNames): string {
  return wishes
    .map(({ part: at, sec, zones, standing }) => {
      const changes = joined([
        ...(sec === 0 ? [] : [t(sec > 0 ? 'wish.longer' : 'wish.shorter', { time: timeWords(Math.abs(sec)) })]),
        ...(zones === 0 ? [] : [t(zones > 0 ? 'wish.harder' : 'wish.easier', { count: Math.abs(zones) })]),
        ...(standing === null ? [] : [t(standing ? 'wish.standing' : 'wish.seated')]),
      ])
      const part = names[at] ?? ''
      const twice = names.filter((name) => name === part).length > 1
      return twice ? t('wish.partAt', { part, time: clock(starts[at] ?? 0), changes }) : t('wish.part', { part, changes })
    })
    .join(' ')
}

/** One press as a sentence for the chat, when it cannot be an edit. */
export function askFor(press: Press, names: PartNames): string {
  const wish: PartWish = {
    part: press.part,
    sec: press.kind === 'length' ? press.by * LENGTH_STEP : 0,
    zones: press.kind === 'effort' ? press.by : 0,
    standing: press.kind === 'standing' ? press.on : null,
  }
  return wishSentence([wish], names)
}

/** What a stored press did, read from the class before it and the class as it is now. */
export function didText(press: Press, before: readonly PartBlock[], after: readonly PartBlock[], names: readonly string[]): string {
  const part = names[press.part] ?? ''
  if (press.kind === 'effort') return t(press.by === 1 ? 'part.did.harder' : 'part.did.easier', { part })
  if (press.kind === 'standing') return t(press.on ? 'part.did.stand' : 'part.did.sit', { part })
  const sum = (blocks: readonly PartBlock[]) => blocks.reduce((total, b) => total + b.sec, 0)
  const by = (viewOf(after, press.part)?.sec ?? 0) - (viewOf(before, press.part)?.sec ?? 0)
  const next = names[press.part + 1]
  return [
    t(by >= 0 ? 'part.did.longer' : 'part.did.shorter', { part, time: timeWords(Math.abs(by)) }),
    ...(Math.abs(by) === LENGTH_STEP ? [] : [t('part.did.beat')]),
    sum(after) === sum(before) && next !== undefined ? t('part.did.keeps', { next }) : t('part.did.class', { total: clock(sum(after)) }),
  ].join(' ')
}
