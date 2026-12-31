import { useRef, useState } from 'react'
import { changePlan, checkout, type Billing } from '../../api/billing'
import { billingError, isQuoteChanged } from '../../api/billingMessages'
import { ApiError } from '../../api/client'
import { NoAnswerError } from '../../api/deadline'
import type { Plan } from '../../api/plan'
import { dayText } from '../../api/planMessages'
import { useBilling } from '../../hooks/useBilling'
import { useCheckedWrite } from '../../hooks/useCheckedWrite'
import { useCheckoutWait } from '../../hooks/useCheckoutWait'
import { useCatalogueResult } from '../../hooks/usePlanView'
import { useT } from '../../i18n/I18n'
import {
  ACTION_LABEL,
  canCancel,
  carriedOut,
  chargedBeforeShown,
  doneKey,
  stillOffered,
  type Choice,
  type ChoiceKind,
} from '../../lib/billingChoice'
import { deferred, safeCheckoutUrl } from '../../lib/checkoutWait'
import { goToProvider } from '../../lib/navigation'
import { newIdempotencyKey } from '../../lib/submittedInput'
import { Notice } from '../forms'
import { Button } from '../ui/button'
import { CheckoutStatus } from './CheckoutStatus'
import { OfferConfirm } from './OfferConfirm'
import { PlanCard } from './PlanCard'
import { ReadFailed } from '../ReadFailed'
import { WriteUnknown } from '../WriteUnknown'
import { Loading } from '../Loading'

/**
 * The three plans on Account, Plan (M7a-5). Everyone sees what each plan includes. Only a tester or an
 * admin (the server's `GET /api/account/billing` answers, anyone else gets 403) also sees prices, the
 * quote and the buy, upgrade, downgrade, cancel and resume actions, marked as test payments. For the
 * rest: "Plans are not open yet", and no price is requested twice or shown.
 */
export function PlanOffers({ plan, onChanged }: { plan: Plan; onChanged: () => void }) {
  const t = useT()
  const options = useCatalogueResult()
  const { catalogue, failed: catalogueFailed } = options
  const { state, reload, retry, replace } = useBilling()
  const action = useCheckedWrite({
    read: async () => {
      const seen = await reload()
      if (seen === null) throw new NoAnswerError()
      return seen
    },
    sure: true,
  })
  const [choice, setChoice] = useState<Choice | null>(null)
  // The plan id, not its text: the name is looked up when the note renders, so a payment that lands
  // before the catalogue or the billing has loaded still names the plan (not its id).
  const [done, setDone] = useState<Choice | null>(null)
  // One key per attempt: a retry after a lost answer is the same request, a refusal starts a new one.
  const attempt = useRef<{ key: string; of: string } | null>(null)
  // The open or unanswered order was charged at once, if it arrived.
  const [charging, setCharging] = useState(false)

  const billing: Billing | null = state.status === 'ready' ? state.billing : null
  const sub = billing?.subscription ?? null
  const nameOf = (id: string) =>
    catalogue?.find((p) => p.id === id)?.name ?? billing?.offers.find((o) => o.plan === id)?.name ?? id
  const offerOf = (id: string) => billing?.offers.find((o) => o.plan === id) ?? null

  // A Paddle checkout completes when the signed notification lands, not when the server answers (ADR 0032 section 7).
  const wait = useCheckoutWait(reload, (paid) => {
    setDone({ kind: paid.kind, plan: paid.plan })
    onChanged()
  })
  const away = wait.status === 'redirecting' || wait.status === 'waiting'

  /** Away from an order that the last look did not find; the same one chosen again keeps its key. */
  const leave = () => {
    action.clear()
    if (action.unknown) action.drop()
  }

  const choose = (kind: ChoiceKind, id: string) => {
    leave()
    setDone(null)
    if (wait.status === 'failed' || wait.status === 'slow') wait.dismiss()
    setChoice({ kind, plan: id })
  }

  const confirm = () => {
    if (choice === null || billing === null) return
    const chosen = choice
    const amount = offerOf(chosen.plan)?.chargeMinor ?? 0
    const of = `${chosen.kind} ${chosen.plan} ${String(amount)}`
    if (attempt.current?.of !== of) attempt.current = { key: newIdempotencyKey(), of }
    const { key } = attempt.current
    setCharging(chargedBeforeShown(chosen, sub))
    void action.send(
      async (listener, turn) => {
        try {
          return chosen.kind === 'buy' || chosen.kind === 'upgrade'
            ? await checkout(chosen.plan, amount, key, listener)
            : await changePlan(chosen.plan, key, listener)
        } catch (error) {
          turn() // another order was chosen meanwhile: its key and its choice stay
          if (error instanceof ApiError) attempt.current = null
          if (isQuoteChanged(error)) {
            // The amount moved: show the new quote and ask again, never charge the old one.
            const fresh = await reload()
            if (fresh === null || !stillOffered(fresh, chosen)) setChoice(null)
          }
          throw error
        }
      },
      {
        about: of,
        whileShown: true, // its key goes with this part: coming back and ordering again would be a second order
        went: (seen) => carriedOut(seen, chosen, sub),
        done: (answer) => {
          attempt.current = null
          if (answer !== null && (chosen.kind === 'buy' || chosen.kind === 'upgrade')) {
            const paying = { plan: chosen.plan, kind: chosen.kind }
            const url = safeCheckoutUrl(answer.checkoutUrl, window.location.href)
            if (url !== null) {
              setChoice(null)
              wait.leave(paying)
              goToProvider(url)
              return
            }
            if (deferred(answer, paying)) {
              replace(answer)
              setChoice(null)
              wait.begin(paying)
              return
            }
          }
          if (answer !== null) replace(answer)
          setChoice(null)
          setDone(chosen)
          onChanged()
        },
        describe: billingError,
      },
    )
  }

  // Unanswered, and perhaps paid for: nothing else is ordered until the plan shows it.
  const closed = action.unknown && charging
  const busy = action.busy || away
  const loading = !catalogueFailed && (catalogue === null || state.status === 'loading')
  const open = choice !== null && billing !== null && stillOffered(billing, choice) ? choice : null
  return (
    <div className="flex flex-col gap-3" data-testid="plan-options">
      <h3 className="m-0 font-display text-lg font-bold">{t('plan.options.title')}</h3>
      {loading ? <Loading className="m-0" /> : null}
      {catalogueFailed && options.failure !== null ? (
        <ReadFailed failure={options.failure} reading={options.reading} onRetry={options.retry} message={t('plan.billing.loadFailed')} />
      ) : null}
      {!loading && state.status === 'closed' ? <Notice>{t('plan.options.closed')}</Notice> : null}
      {!loading && !catalogueFailed && state.status === 'failed' ? (
        <ReadFailed failure={state.failure} reading={state.reading} onRetry={retry} message={t('plan.billing.loadFailed')} />
      ) : null}
      {!loading && billing !== null ? <Notice>{t('plan.options.testing')}</Notice> : null}
      {sub !== null && sub.status === 'active' ? (
        <p className="m-0" data-testid="plan-subscription">
          {t(sub.cancelAtEnd ? 'plan.sub.cancels' : sub.nextPlan !== null ? 'plan.sub.downgrades' : 'plan.sub.renews', {
            name: nameOf(sub.plan),
            next: sub.nextPlan === null ? '' : nameOf(sub.nextPlan),
            end: dayText(sub.periodEnd) ?? '',
          })}
        </p>
      ) : null}
      <WriteUnknown
        write={action}
        texts={charging ? { late: 'unknown.plan.charged', lost: 'unknown.plan.charged' } : { lost: 'unknown.plan.lost' }}
      >
        {done !== null ? <Notice kind="success">{t(doneKey(done.kind), { name: nameOf(done.plan) })}</Notice> : away ? <></> : null}
      </WriteUnknown>
      <CheckoutStatus status={wait.status} onAgain={wait.again} onDismiss={wait.dismiss} />
      {action.error ? <Notice kind="error">{action.error}</Notice> : null}
      {open === null ? null : (
        <OfferConfirm
          choice={open}
          offer={offerOf(open.plan)}
          name={nameOf(open.kind === 'cancel' ? (sub?.plan ?? '') : open.plan)}
          sub={sub}
          busy={busy}
          closed={closed}
          onConfirm={confirm}
          onBack={() => {
            setChoice(null)
            leave()
          }}
        />
      )}
      <ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(min(15rem,100%),1fr))] gap-4 p-0">
        {(loading ? [] : (catalogue ?? [])).map((cat) => (
          <PlanCard
            key={cat.id}
            plan={cat}
            current={cat.id === plan.plan}
            offer={offerOf(cat.id)}
            sub={sub}
            busy={busy || closed}
            onChoose={(kind) => {
              choose(kind, cat.id)
            }}
          />
        ))}
      </ul>
      {!loading && billing !== null && canCancel(sub) && open === null ? (
        <p className="m-0">
          <Button
            variant="secondary"
            disabled={busy || closed}
            onClick={() => {
              choose('cancel', 'free')
            }}
          >
            {t(ACTION_LABEL.cancel)}
          </Button>
        </p>
      ) : null}
    </div>
  )
}
