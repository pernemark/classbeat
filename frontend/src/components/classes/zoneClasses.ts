/**
 * Zone colours as static Tailwind classes. The CSP refuses `style="…"` in served HTML, so the
 * public pages' prerender cannot use `style={}` (ADR 0030). The class names are written out in
 * full so Tailwind's scanner finds them; index 0 is zone 1.
 */
const FILL = [
  'fill-zone-1',
  'fill-zone-2',
  'fill-zone-3',
  'fill-zone-4',
  'fill-zone-5',
  'fill-zone-6',
  'fill-zone-7',
] as const

const BG = ['bg-zone-1', 'bg-zone-2', 'bg-zone-3', 'bg-zone-4', 'bg-zone-5', 'bg-zone-6', 'bg-zone-7'] as const

/** The zones under 3:1 against the light theme's ground (styles/rideContrast.test.ts). */
export const isFaintZone = (zone: number) => zone <= 4

function pick(list: readonly string[], zone: number): string {
  return list[Math.min(Math.max(Math.round(zone), 1), 7) - 1] ?? ''
}

export const zoneFill = (zone: number) => pick(FILL, zone)
export const zoneBg = (zone: number) => pick(BG, zone)
