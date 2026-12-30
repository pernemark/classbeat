import { Minus, Plus } from 'lucide-react'
import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { useT } from '../../i18n/I18n'
import { cn } from '../../lib/cn'
import type { Asked } from '../../lib/ride/wish_policy'
import type { PartView } from '../../lib/ride/part_model'
import type { Off, Press } from '../../lib/ride/partEdit_policy'
import { offText, pressId, pressName, type Control } from '../../lib/ride/partWords'
import { clock } from '../../lib/workout'
import { useClearOfBar } from './useClearOfBar'

/** A key that is held down presses once: every press may be a revision of its own. */
const once = (event: KeyboardEvent) => {
  if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault()
}

const LOOK =
  'min-h-12 cursor-pointer rounded-md border-2 border-solid border-edge bg-bg text-text hover:bg-raised aria-disabled:cursor-not-allowed aria-disabled:border-line aria-disabled:bg-raised aria-disabled:text-muted'

const NOT_ASKED: Asked = { length: false, effort: false, standing: false }

export interface SongControl {
  /** What the button does, and the song at the place. */
  label: string
  title: string
  off: string | null
  press: () => void
}

/**
 * The controls under the ride for the part at the place (ADR 0043 section 4): its length, its effort, seated
 * or standing at the top, and another song. A control that is off keeps the focus and says why under the
 * row. What a press does is the caller's: an edit of the draft, or a wish in the message box.
 */
export function PartControls({
  part,
  name,
  next,
  view,
  asked = NOT_ASKED,
  said = '',
  allOff,
  offOf,
  onPress,
  running = false,
  quiet = false,
  song,
  children,
}: {
  part: number
  name: string
  /** The part after it, or null. */
  next: string | null
  view: PartView
  /** The values that are asked for, not stored. */
  asked?: Asked
  /** The wish these presses wrote: what it adds at the bottom of a phone never covers the pressed control. */
  said?: string
  /** Why nothing can be pressed now. */
  allOff: string | null
  offOf: (press: Press) => Off | null
  onPress: (press: Press) => void
  /** A running class has no position. */
  running?: boolean
  /** The class is being rehearsed: the reasons would come and go. */
  quiet?: boolean
  song: SongControl | null
  /** Under the controls and their reasons. */
  children?: ReactNode
}) {
  const t = useT()
  const id = useId()
  const pressed = useRef<HTMLElement>(null)
  useClearOfBar(pressed, said === '' ? null : said)
  const why = new Map<string, string>()
  const reasonOf = (control: Control, press: Press): string | null => {
    if (allOff !== null) return allOff
    const off = offOf(press)
    return off === null ? null : offText(control, off, next ?? '')
  }
  /** The id of a reason's line; the same reason is said once. */
  const lineOf = (reason: string): string => {
    const known = why.get(reason)
    if (known !== undefined) return known
    const line = `${id}-${String(why.size)}`
    why.set(reason, line)
    return line
  }
  const attrs = (reason: string | null, act: () => void) => ({
    type: 'button' as const,
    'aria-disabled': reason !== null,
    'aria-describedby': reason === null ? undefined : lineOf(reason),
    onKeyDown: once,
    onClick: () => {
      if (reason === null) act()
    },
  })
  const stepButton = (control: Control, press: Press, icon: ReactNode) => (
    <button
      {...attrs(reasonOf(control, press), () => {
        onPress(press)
      })}
      aria-label={pressName(press, name)}
      data-press={pressId(press)}
      className={cn(LOOK, 'inline-flex w-12 shrink-0 items-center justify-center p-0')}
    >
      {icon}
    </button>
  )
  const stepper = (control: 'length' | 'effort', value: string) => (
    <div className="flex items-center justify-between gap-1 rounded-md bg-raised" data-testid={`part-${control}`}>
      {stepButton(control, { kind: control, part, by: -1 }, <Minus aria-hidden="true" size={20} strokeWidth={2.5} />)}
      <p className="m-0 min-w-0 text-center text-[0.8125rem] break-words leading-tight">
        <strong className="block text-base whitespace-nowrap tabular-nums">{value}</strong>
        {t(asked[control] ? 'part.wished' : control === 'length' ? 'part.length' : 'part.effort')}
      </p>
      {stepButton(control, { kind: control, part, by: 1 }, <Plus aria-hidden="true" size={20} strokeWidth={2.5} />)}
    </div>
  )
  const wide = cn(LOOK, 'flex min-w-0 flex-col items-start justify-center px-3 py-1 text-left break-words text-[0.9375rem] leading-tight font-semibold')
  const under = 'max-w-full break-words text-[0.8125rem] font-normal'
  const standing: Press = { kind: 'standing', part, on: !view.standing }
  const controls = (
    <>
      {stepper('length', clock(view.sec))}
      {stepper('effort', t('place.zone', { zone: view.top }))}
      {running ? null : (
        <button
          {...attrs(reasonOf('standing', standing), () => {
            onPress(standing)
          })}
          className={wide}
          data-press={pressId(standing)}
          data-testid="part-standing"
        >
          {t(view.standing ? 'part.sit' : 'part.stand')}{' '}
          <span className={under}>{t(asked.standing ? (view.standing ? 'part.sitWished' : 'part.standWished') : view.standing ? 'part.sitNow' : 'part.standNow')}</span>
        </button>
      )}
      {song === null ? null : (
        <button {...attrs(song.off, song.press)} className={wide} data-testid="part-song">
          {song.label}{' '}
          <span className={under}>{song.title}</span>
        </button>
      )}
    </>
  )
  return (
    <div className="@container flex flex-col gap-2 pt-1" data-testid="part-controls">
      <div
        role="group"
        aria-label={t('part.group', { part: name })}
        onClickCapture={(event) => {
          pressed.current = event.target instanceof Element ? event.target.closest('button') : null
        }}
        className="grid gap-2 @min-[20rem]:grid-cols-2 @min-[44rem]:grid-cols-4">
        {controls}
      </div>
      {why.size === 0 ? null : (
        <ul className={quiet ? 'sr-only' : 'm-0 flex list-none flex-col gap-0.5 p-0 text-sm text-muted'} data-testid="part-reasons">
          {[...why].map(([reason, line]) => (
            <li key={line} id={line}>
              {reason}
            </li>
          ))}
        </ul>
      )}
      {children}
    </div>
  )
}
