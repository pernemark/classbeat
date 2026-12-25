import type { RefObject } from 'react'
import * as rideReader from '../../lib/rideReader'
import { useWordsEditWith } from './useWordsEditWith'

export type { WordsEdit } from './useWordsEditWith'

/** The start page's corrections: its reader is there from the start. */
export function useWordsEdit(words: string, box: RefObject<HTMLTextAreaElement | null>, change: (text: string) => void, letGo?: () => void) {
  return useWordsEditWith(rideReader, words, box, change, letGo)
}
