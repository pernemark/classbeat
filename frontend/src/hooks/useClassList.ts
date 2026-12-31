import { useState } from 'react'
import { listClasses, type ClassSummary } from '../api/classes'
import { useRead, type Read } from './useRead'

export interface ClassList extends Read<ClassSummary[]> {
  /** The last re-read was asked for by a deletion that went through: only then may a failed one say so. */
  went: boolean
  /** A class was deleted: its row is dropped at once, whatever the re-read brings. */
  deleted: (id: string) => void
  /** A deletion that was refused, or whose outcome is not known: reads again and claims nothing. */
  changed: () => void
}

/** The user's classes. A re-read keeps the rows meanwhile, and when it brings nothing. */
export function useClassList(): ClassList {
  const read = useRead(listClasses)
  const [gone, setGone] = useState<string[]>([])
  const [went, setWent] = useState(false)
  const again = (success: boolean) => {
    setWent(success)
    void read.reload()
  }
  return {
    ...read,
    data: read.data?.filter((c) => !gone.includes(c.id)),
    went,
    deleted: (id) => {
      setGone((was) => [...was, id])
      again(true)
    },
    changed: () => {
      again(false)
    },
  }
}
