import type { PartView } from './part_model'
import { LENGTH_STEP, type Off, type Press } from './partEdit_policy'

// The presses under the ride while there is nothing to edit (ADR 0042 section 4: a sketch, or a list that
// waits): they are collected as a wish, one sentence in the message box, and only Send sends it. What the
// instructor wrote or changed by hand is never written over. Pure.

export interface PartWish {
  part: number
  /** Seconds longer (or shorter). */
  sec: number
  /** Zones harder (or easier). */
  zones: number
  /** Null: as it is. */
  standing: boolean | null
}

export interface WishBox {
  text: string
  /** What the untouched sentence in the text says. */
  wishes: readonly PartWish[]
  /** That sentence, exactly as it was written; empty when there is none. */
  written: string
  /** The text holds a wish that is not `written`: changed by hand, or refused and brought back. */
  kept: boolean
  /** The version the wishes are about. */
  version: string
}

export const EMPTY_BOX: WishBox = { text: '', wishes: [], written: '', kept: false, version: '' }

/** The part shorter than this is not asked for. */
const LEAST_SEC = 30

/** An unsent wish stands in the box: an approval would leave it out. */
export function hasWish(box: WishBox): boolean {
  return box.written !== '' || box.kept
}

/** The text after typing. A written sentence that was changed is the instructor's own from then on. */
export function typed(box: WishBox, text: string): WishBox {
  if (text.trim() === '') return { ...EMPTY_BOX, text }
  if (box.written === '' || text.includes(box.written)) return { ...box, text }
  return { ...box, text, wishes: [], written: '', kept: true }
}

/** The text of a message that was refused comes back into an empty box; it is an unsent wish again. */
export function broughtBack(box: WishBox, text: string): WishBox {
  return box.text.trim() === '' ? { ...EMPTY_BOX, text, kept: text.trim() !== '' } : box
}

/** The box after `text` was stored; a box that says something else by now stays. */
export function sent(box: WishBox, text: string): WishBox {
  return box.text.trim() === text.trim() ? EMPTY_BOX : box
}

/** The wishes that hold for `version`: those of another class shape are only text by now. */
export function wishesFor(box: WishBox, version: string): readonly PartWish[] {
  return box.version === version ? box.wishes : []
}

function wishOf(wishes: readonly PartWish[], part: number): PartWish {
  return wishes.find((w) => w.part === part) ?? { part, sec: 0, zones: 0, standing: null }
}

/** Which of a part's values are asked for, not stored. */
export interface Asked {
  length: boolean
  effort: boolean
  standing: boolean
}

export function askedFor(wishes: readonly PartWish[], part: number): Asked {
  const wish = wishOf(wishes, part)
  return { length: wish.sec !== 0, effort: wish.zones !== 0, standing: wish.standing !== null }
}

/** The part as wished. */
export function wished(view: PartView, wishes: readonly PartWish[], part: number): PartView {
  const wish = wishOf(wishes, part)
  return { sec: view.sec + wish.sec, top: view.top + wish.zones, standing: wish.standing ?? view.standing }
}

/** Why a wish cannot go further; `view` is the part as wished so far. */
export function wishOff(view: PartView, press: Press, topZone: number): Off | null {
  if (press.kind === 'length') return press.by === -1 && view.sec - LENGTH_STEP < LEAST_SEC ? 'short' : null
  if (press.kind === 'effort') return press.by === 1 ? (view.top >= topZone ? 'top' : null) : view.top <= 1 ? 'bottom' : null
  return null
}

function added(wishes: readonly PartWish[], view: PartView, press: Press): PartWish[] {
  const was = wishOf(wishes, press.part)
  const now: PartWish =
    press.kind === 'length'
      ? { ...was, sec: was.sec + press.by * LENGTH_STEP }
      : press.kind === 'effort'
        ? { ...was, zones: was.zones + press.by }
        : { ...was, standing: press.on === view.standing ? null : press.on }
  const says = now.sec !== 0 || now.zones !== 0 || now.standing !== null
  return [...wishes.filter((w) => w.part !== press.part), ...(says ? [now] : [])].sort((a, b) => a.part - b.part)
}

const joined = (...pieces: string[]) => pieces.map((p) => p.trim()).filter((p) => p !== '').join(' ')

/**
 * One more press: the sentence written before is replaced where it stands, and a new one is added after what
 * is there. `view` is the part as the page shows it, without wishes; `say` writes the sentence.
 */
export function pressed(box: WishBox, version: string, view: PartView, press: Press, say: (wishes: readonly PartWish[]) => string): WishBox {
  const stale = box.written !== '' && box.version !== version
  const wishes = added(stale ? [] : box.wishes, view, press)
  const written = wishes.length === 0 ? '' : say(wishes)
  const at = stale || box.written === '' ? -1 : box.text.lastIndexOf(box.written)
  const text =
    at === -1 ? joined(box.text, written) : written === '' ? joined(box.text.slice(0, at), box.text.slice(at + box.written.length)) : box.text.slice(0, at) + written + box.text.slice(at + box.written.length)
  return { text, wishes, written, kept: (box.kept || stale) && text !== '', version }
}
