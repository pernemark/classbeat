import { listClasses, type ClassSummary } from '../api/classes'
import { useRead, type Read } from './useRead'

/** The user's classes. A re-read keeps the rows meanwhile, and when it brings nothing (`ReadStale`). */
export function useClassList(): Read<ClassSummary[]> {
  return useRead(listClasses)
}
