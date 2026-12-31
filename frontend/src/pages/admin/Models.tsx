import { STAGE_GROUPS, getModels } from '../../api/adminModels'
import { Chip } from '../../components/ui/chip'
import { ModelRouteCard } from './ModelRouteCard'
import { ReadState } from './ReadState'
import { SectionTitle } from './Table'
import { useAdminRead } from './useAdminRead'

/**
 * The model routes (ADR 0012 section 5, ADR 0031 section 8): for each plan its route key, the
 * quality word users see (Standard, Better, Best) and the model and effort each stage maps to.
 * An admin sets a route here; the server refuses a model without a passing eval and the page
 * says so. Model names appear in this admin area only.
 */
export function Models() {
  const read = useAdminRead(getModels)
  const view = read.data
  const reload = read.reload

  return (
    <section aria-labelledby="admin-models-title">
      <SectionTitle id="admin-models-title">Model routes</SectionTitle>
      <p className="m-0 mb-4 text-muted">
        A plan&apos;s jobs use the routes of its route key. A plan with no route uses the bootstrap model. A model must
        have passed the eval suite before it can be set.
      </p>
      <ReadState read={read} />
      {view !== undefined ? (
        <div className="flex flex-col gap-4">
          {view.plans.map((plan) => (
            <section key={plan.id} className="panel" aria-labelledby={`model-plan-${plan.id}`}>
              <h3 id={`model-plan-${plan.id}`} className="panel__title">
                {plan.name}
              </h3>
              <p className="m-0 mb-3 flex flex-wrap items-center gap-2">
                <Chip tone="ok" data-testid={`quality-${plan.id}`}>
                  {plan.quality}
                </Chip>
                <span className="text-muted">
                  Route key <code>{plan.routeKey}</code>
                </span>
              </p>
              <div className="flex flex-col gap-4">
                {STAGE_GROUPS.map((stage) => (
                  <ModelRouteCard
                    key={stage}
                    plan={plan}
                    stage={stage}
                    route={view.routes.find((r) => r.routeKey === plan.routeKey && r.stageGroup === stage)}
                    catalog={view.catalog}
                    onChanged={reload}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : null}
    </section>
  )
}
