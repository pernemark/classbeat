import { describe, expect, it } from 'vitest'
import type { Press } from './partEdit_policy'
import { askFor, wishSentence } from './partWords'
import { EMPTY_BOX, broughtBack, hasWish, pressed, sent, typed, wished, wishesFor, wishOff, type WishBox } from './wish_policy'

const VIEW = { sec: 480, top: 4, standing: true }
const NAMES = { names: ['Warm up', 'Climb 2', 'Breathe', 'Breathe'], starts: [0, 300, 780, 900] }
const say = (wishes: Parameters<typeof wishSentence>[0]) => wishSentence(wishes, NAMES)
const press = (box: WishBox, act: Press, version = 'v1') => pressed(box, version, VIEW, act, say)
const longer: Press = { kind: 'length', part: 1, by: 1 }
const shorter: Press = { kind: 'length', part: 1, by: -1 }
const harder: Press = { kind: 'effort', part: 1, by: 1 }
const seated: Press = { kind: 'standing', part: 1, on: false }
const all = (acts: Press[], from = EMPTY_BOX) => acts.reduce((box, act) => press(box, act), from)

describe('presses before an approval are one sentence in the message box', () => {
  it('says all of them, and more presses change the same sentence', () => {
    expect(all([longer]).text).toBe('Climb 2: 30 seconds longer.')
    expect(all([longer, longer, harder, seated]).text).toBe('Climb 2: 1 minute longer, one zone harder, seated at the top.')
    expect(all([longer, longer, longer]).text).toBe('Climb 2: 1 minute 30 seconds longer.')
  })

  it('takes itself back when the presses cancel out', () => {
    const box = all([longer, seated, shorter, { ...seated, on: true }])
    expect([box.text, hasWish(box)]).toEqual(['', false])
  })

  it('keeps what the instructor wrote around it', () => {
    let box = typed(press(typed(EMPTY_BOX, 'More rock.'), longer), 'More rock. Climb 2: 30 seconds longer. And louder.')
    box = press(box, harder)
    expect(box.text).toBe('More rock. Climb 2: 30 seconds longer, one zone harder. And louder.')
    expect(press(press(box, shorter), { ...harder, by: -1 }).text).toBe('More rock. And louder.')
  })

  it('never writes over a sentence that was changed by hand', () => {
    const mine = 'Climb 2: 30 seconds longer, but softly.'
    const box = typed(all([longer]), mine)
    expect([box.wishes, hasWish(box)]).toEqual([[], true])
    expect(press(box, harder).text).toBe(`${mine} Climb 2: one zone harder.`)
    expect(hasWish(typed(box, '  '))).toBe(false)
  })

  it('leaves the sentence of a class of another shape as text', () => {
    const box = all([longer])
    expect(wishesFor(box, 'v2')).toEqual([])
    const next = press(box, harder, 'v2')
    expect(next.text).toBe('Climb 2: 30 seconds longer. Climb 2: one zone harder.')
    expect(next.wishes).toEqual([{ part: 1, sec: 0, zones: 1, standing: null }])
  })

  it('is gone once sent, and keeps what was written meanwhile', () => {
    const box = all([longer])
    expect(sent(box, box.text)).toEqual(EMPTY_BOX)
    expect(sent(press(box, harder), box.text).text).toBe('Climb 2: 30 seconds longer, one zone harder.')
  })

  it('is an unsent wish again when its message was refused and its text comes back', () => {
    const back = broughtBack(sent(all([longer]), all([longer]).text), 'Climb 2: 30 seconds longer.')
    expect([back.text, hasWish(back)]).toEqual(['Climb 2: 30 seconds longer.', true])
    expect(broughtBack(all([harder]), 'Old').text).toBe('Climb 2: one zone harder.')
    expect(press(back, harder).text).toBe('Climb 2: 30 seconds longer. Climb 2: one zone harder.')
  })

  it('names two parts in their order, and says where a name that is used twice starts', () => {
    const box = all([{ kind: 'effort', part: 3, by: -1 }, longer])
    expect(box.text).toBe('Climb 2: 30 seconds longer. Breathe (from 15:00): one zone easier.')
  })

  it('shows the values as wished and stops at the ends', () => {
    expect(wished(VIEW, all([longer, harder, seated]).wishes, 1)).toEqual({ sec: 510, top: 5, standing: false })
    expect(wished(VIEW, all([longer]).wishes, 0)).toEqual(VIEW)
    expect(wishOff({ ...VIEW, top: 7 }, harder, 7)).toBe('top')
    expect(wishOff({ ...VIEW, top: 5 }, harder, 5)).toBe('top')
    expect(wishOff({ ...VIEW, top: 1 }, { ...harder, by: -1 }, 7)).toBe('bottom')
    expect(wishOff({ ...VIEW, sec: 45 }, shorter, 7)).toBe('short')
    expect([longer, shorter, harder, seated].map((p) => wishOff(VIEW, p, 7))).toEqual([null, null, null, null])
  })

  it('asks for one refused press in the same words', () => {
    expect([longer, harder, seated].map((p) => askFor(p, NAMES))).toEqual(['Climb 2: 30 seconds longer.', 'Climb 2: one zone harder.', 'Climb 2: seated at the top.'])
  })
})
