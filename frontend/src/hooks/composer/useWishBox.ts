import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DraftSegment } from '../../api/draftTypes'
import { blocksOf, shapeKey, viewOf } from '../../lib/ride/part_model'
import type { Press } from '../../lib/ride/partEdit_policy'
import { wishSentence, type PartNames } from '../../lib/ride/partWords'
import { EMPTY_BOX, hasWish, pressed, sent, typed, wishesFor, type WishBox } from '../../lib/ride/wish_policy'

/**
 * The text of the composer's message box, and the wish the controls under the ride write in it (ADR 0043
 * section 4). `segments` is the class shown: a wish is about its parts. `restore` is a refused message's text: it comes back once, and only into an empty box.
 * `stored` is the last message the server took, from here or sent again from the next step: it leaves the box, unless it was edited since.
 */
export function useWishBox(segments: readonly DraftSegment[] | null, restore: { id: string; text: string } | null, stored: { id: string; text: string } | null) {
  const version = useMemo(() => shapeKey(segments ?? []), [segments])
  const [box, setBox] = useState<WishBox>(EMPTY_BOX)
  const restored = useRef<string | null>(null)
  useEffect(() => {
    if (restore === null || restored.current === restore.id) return
    restored.current = restore.id
    setBox((now) => (now.text.trim() === '' ? typed(EMPTY_BOX, restore.text) : now))
  }, [restore])
  const type = useCallback((text: string | ((now: string) => string)) => {
    setBox((now) => typed(now, typeof text === 'string' ? text : text(now.text)))
  }, [])
  const [seen, setSeen] = useState(stored)
  if (stored !== seen) {
    setSeen(stored)
    if (stored !== null) setBox((now) => sent(now, stored.text))
  }
  const press = useCallback(
    (act: Press, names: PartNames) => {
      const view = viewOf(blocksOf(segments ?? []), act.part)
      if (view !== null) setBox((now) => pressed(now, version, view, act, (wishes) => wishSentence(wishes, names)))
    },
    [segments, version],
  )
  const live = box.version === version
  return { text: box.text, type, press, wishes: wishesFor(box, version), written: live ? box.written : '', unsent: hasWish(box) }
}

export type WishBoxFlow = ReturnType<typeof useWishBox>
