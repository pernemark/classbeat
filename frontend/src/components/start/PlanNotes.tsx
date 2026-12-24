import type { PlanAllowance } from '../newclass/usePlanAllowance'
import { ClassesLeft } from './ClassesLeft'
import { PlanLength } from './PlanLength'

/** The plan's two notes under the Start button: classes left this month and the longest class it allows. */
export function PlanNotes({
  classesLeft,
  allowed,
  settled,
}: {
  classesLeft: number | null
  allowed: PlanAllowance['allowed']
  settled: boolean
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <ClassesLeft count={classesLeft} />
      <PlanLength allowed={allowed} settled={settled} />
    </div>
  )
}
