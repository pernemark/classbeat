import { useState } from 'react'
import type { ClassSummary } from '../../api/classes'
import type { StepAsk } from '../../lib/composer/classStep_policy'
import { askOf, musicGate, type MusicGate } from '../../lib/composer/musicGate'
import { SKETCH } from '../../lib/composer/workspaceKind'
import type { Handoff } from '../useHandoff'
import { useMusicSetup, type MusicSetup } from './useMusicSetup'

/** What a confirmed reading waits for before its design (no music, or running: neither has a sketch first). */
function designAsk(refusal: string | null, setup: MusicSetup): StepAsk | null {
  if (refusal === 'needs_spotify') {
    if (setup.songs === null) return null
    return setup.songs.kind === 'needs_spotify' ? 'spotifyForDesign' : 'designReady'
  }
  if (setup.mowl === null) return null
  return setup.mowl === 'connected' ? 'design' : setup.mowl === 'again' ? 'mowlAgain' : 'mowlForDesign'
}

/**
 * What the class waits for from the user before it can go on (ADR 0043 section 6): a connection, or in a
 * class begun without MOWL the press. It gathers what that takes and what the press does; whether it is
 * the next step now is `classStep`'s to say.
 */
export function useClassAsk(summary: ClassSummary, currentOrigin: string | null, handoff: Handoff) {
  // The music question and the connections gate the song search while it has not started for the current sketch.
  const decision = summary.composer.musicDecision
  const begunWithout = summary.composer.begunWithoutMowl
  const searchOpen =
    decision !== null &&
    currentOrigin === SKETCH &&
    (summary.composer.fill === null || summary.composer.fill.sketchRevisionId !== summary.currentRevisionId)
  // Refused and not stored, so the class waits. A class begun with MOWL stores `needs_spotify`: `HandoffStatus` has it.
  const designWaits =
    handoff.phase === 'refused' && (handoff.refusal === 'needs_mowl' || (handoff.refusal === 'needs_spotify' && begunWithout))
  const setup = useMusicSetup(searchOpen || designWaits)
  // The sketch whose song search the user asked for (a class begun without MOWL never starts it itself).
  const [pressed, setPressed] = useState<string | null>(null)
  const gate: MusicGate = musicGate(decision, setup.songs, searchOpen, {
    state: setup.mowl,
    begunWithout,
    pressed: pressed !== null && pressed === summary.currentRevisionId,
  })
  const waits = askOf(gate)
  const ask = designWaits ? designAsk(handoff.refusal, setup) : waits === 'mowl' && setup.mowl === 'again' ? 'mowlAgain' : waits
  const [connecting, setConnecting] = useState(false)
  const [answer, setAnswer] = useState(0)
  const onAsk = (asked: StepAsk) => {
    if (asked === 'find') setPressed(summary.currentRevisionId)
    else if (asked === 'design' || asked === 'designReady') handoff.retry()
    else setConnecting(true)
  }
  const signIn = {
    open: connecting,
    qr: setup.mowlQr,
    before: setup.mowlRow,
    onSeen: setup.refresh,
    onClose: () => {
      setConnecting(false)
    },
    onConnected: () => {
      setConnecting(false)
      setAnswer((n) => n + 1)
      setup.refresh()
    },
  }
  return { searchOpen, designWaits, setup, gate, ask, onAsk, begunWithout, signIn, answer }
}
