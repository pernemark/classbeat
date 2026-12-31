import { getJobs, JOB_WINDOWS } from '../../api/adminJobs'
import { SelectField } from '../../components/classes/fields'
import { Link, useQuery, useRouter } from '../../router/Router'
import { PlayerEventsSection } from './PlayerEvents'
import { ReadState } from './ReadState'
import { DataTable, SectionTitle, SubTitle, when } from './Table'
import { useAdminRead } from './useAdminRead'

function windowOf(value: string | null): number {
  const days = Number(value)
  return (JOB_WINDOWS as readonly number[]).includes(days) ? days : 7
}

function owner(userId: string, email: string | null) {
  return (
    <Link key="owner" to={`/admin/users/${userId}`}>
      {email ?? 'Deleted account'}
    </Link>
  )
}

/**
 * Jobs (ADR 0011 section 6), read only: counts per state, waiting approvals, recent failures by
 * category, uncertain external operations and (`PlayerEventsSection`, its own audited request)
 * the player events that could not be delivered (ADR 0034 section 2). An uncertain operation
 * is never resolved here: it is its user's to resolve (ADR 0005 section 7), or a later song pick or
 * the output's own actions settle it. A pool write's own MOWL attach, which nobody resolves, is
 * not listed (ADR 0006 amendment of 2026-12-22).
 */
export function Jobs() {
  const { path: pathname, navigate } = useRouter()
  const days = windowOf(useQuery().get('days'))
  // Another window shows "Loading" until its answer.
  const read = useAdminRead((signal) => getJobs(days, signal), String(days))
  const data = read.data

  return (
    <section aria-labelledby="admin-jobs-title">
      <SectionTitle id="admin-jobs-title">Jobs</SectionTitle>
      {/* Kept mounted while a window loads or fails, so focus and the choice stay. */}
      <form className="mb-4 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault() }}>
        <SelectField
          label="Failures in the last"
          value={String(days)}
          onChange={(e) => {
            navigate(`${pathname}?days=${e.target.value}`)
          }}
        >
          {JOB_WINDOWS.map((d) => (
            <option key={d} value={String(d)}>
              {d} days
            </option>
          ))}
        </SelectField>
      </form>
      <ReadState read={read} />
      {data !== undefined ? (
        <>
          <SubTitle>Jobs by state</SubTitle>
          <DataTable
            caption="Jobs by state"
            head={['State', 'Jobs']}
            empty="No jobs."
            rows={data.states.map((s) => ({ key: s.state, cells: [s.state, s.count] }))}
          />

          <SubTitle>Waiting for approval</SubTitle>
          <DataTable
            caption="Jobs waiting for approval"
            head={['User', 'Kind', 'Waiting since', 'Expires']}
            empty="Nothing is waiting for approval."
            rows={data.waitingApprovals.map((w, index) => ({
              key: `${w.userId}-${String(index)}`,
              cells: [owner(w.userId, w.email), w.kind, when(w.waitingSince), when(w.expiresAt)],
            }))}
          />

          <SubTitle>Uncertain external operations</SubTitle>
          <p className="m-0 mb-2 text-muted">
            A write whose outcome is not known. The user resolves it from their class page.
          </p>
          <DataTable
            caption="Uncertain external operations"
            head={['User', 'Kind', 'Since', 'Job']}
            empty="No uncertain operations."
            rows={data.uncertainOperations.map((o, index) => ({
              key: `${o.userId}-${String(index)}`,
              cells: [owner(o.userId, o.email), o.kind, when(o.since), o.jobState ?? 'Class deleted'],
            }))}
          />

          <SubTitle>Recent failures</SubTitle>
          <DataTable
            caption="Failed jobs by kind and category"
            head={['Kind', 'Category', 'Failures', 'Latest']}
            empty="No failures in this period."
            rows={data.failures.map((f) => ({
              key: `${f.kind}/${f.category}`,
              cells: [f.kind, f.category, f.count, when(f.lastAt)],
            }))}
          />

        </>
      ) : null}
      <PlayerEventsSection />
    </section>
  )
}
