import type { InterpretationItem } from '../api/interpretationItems'
import { describeSection, isShapeReading, sectionOf, shapeIndex, type Section } from './shapeNote'

// The reading's ride as a timeline (owner, 2026-11-28: the planning stage uses the screen). Pure: the
// parts come from the reading's closed `shape.N` sections; their lengths are a first guess (a section's
// own minutes when the reading has them, else a share of the class by kind), so the page says so. The
// warm-up and cool-down classbeat adds are drawn as added parts.

export type Zone = 1 | 2 | 3 | 4 | 5

export interface RidePart {
  id: string
  title: string
  /** The instructor's own words for it (plain text), or null. */
  quote: string | null
  /** classbeat adds it (a warm-up or cool-down the request did not name). */
  added: boolean
  minutes: number
  /** The bar's height, 0 to 100. */
  level: number
  zone: Zone
}

const WEIGHT: Record<Section['kind'], number> = { warmup: 10, climb: 9, efforts: 10, flat: 7, recovery: 4, cooldown: 5 }

function look(section: Section): { level: number; zone: Zone } {
  const hard = section.effort === 'hard'
  const easy = section.effort === 'easy'
  switch (section.kind) {
    case 'warmup':
      return { level: section.trend === 'rising' ? 42 : 34, zone: 2 }
    case 'climb':
      return { level: hard ? 82 : easy ? 52 : section.trend === 'rising' ? 74 : 66, zone: hard ? 4 : 3 }
    case 'efforts':
      return { level: easy ? 72 : section.effort === 'moderate' ? 86 : 100, zone: section.effort === 'moderate' ? 4 : 5 }
    case 'flat':
      return { level: 46, zone: 2 }
    case 'recovery':
      return { level: 30, zone: 1 }
    case 'cooldown':
      return { level: 24, zone: 1 }
  }
}

/** The class length the reading names (`length_min`), or null. */
export function readLength(items: readonly InterpretationItem[]): number | null {
  const item = items.find((i) => i.path === 'length_min' && i.origin !== 'not_as_asked')
  const value = item?.value
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 300 ? value : null
}

/** The ride as read, in order, with the parts classbeat adds; null when the reading has no parts. */
export function rideParts(items: readonly InterpretationItem[]): RidePart[] | null {
  const found = items
    .filter(isShapeReading)
    .map((item) => ({ item, at: shapeIndex(item.path) ?? 0, section: sectionOf(item.value)! }))
    .sort((a, b) => a.at - b.at)
  if (found.length === 0) return null
  const sections: { section: Section; quote: string | null; added: boolean; id: string }[] = found.map(({ item, at, section }) => ({
    section,
    quote: item.quote,
    added: false,
    id: `${item.path}.${String(at)}`,
  }))
  if (!sections.some((s) => s.section.kind === 'warmup')) sections.unshift({ section: { kind: 'warmup' }, quote: null, added: true, id: 'added.warmup' })
  if (!sections.some((s) => s.section.kind === 'cooldown')) sections.push({ section: { kind: 'cooldown' }, quote: null, added: true, id: 'added.cooldown' })

  const total = readLength(items)
  const fixed = sections.reduce((sum, s) => sum + (s.section.minutes ?? 0), 0)
  const open = sections.filter((s) => s.section.minutes === undefined)
  const weights = open.reduce((sum, s) => sum + WEIGHT[s.section.kind], 0)
  const left = total === null ? weights : Math.max(total - fixed, open.length)
  return sections.map(({ section, quote, added, id }) => {
    const minutes = section.minutes ?? (weights === 0 ? 1 : (left * WEIGHT[section.kind]) / weights)
    return { id, title: describeSection(section), quote, added, minutes, ...look(section) }
  })
}

/** Where each part starts, in whole minutes (for the time labels). */
export function starts(parts: readonly RidePart[]): number[] {
  let at = 0
  return parts.map((part) => {
    const start = Math.round(at)
    at += part.minutes
    return start
  })
}
