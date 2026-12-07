import { Link, useSearchParams } from 'react-router-dom'
import { GridPattern } from '@/shared/components/ui/GridPattern'
import { PageHead } from '@/shared/components/ui/PageHead'
import { Button } from '@/shared/components/ui/Button'
import { AlertIcon, ArrowLeftIcon } from '@/shared/components/ui/icons'
import { useChangePlan, useCheckout, usePlans, usePortal, useSubscription } from '../hooks'
import { PlanCard } from '../components/PlanCard'
import { UsageMeter } from '../components/UsageMeter'
import { UsageStat } from '../components/UsageStat'
import { NeedHelpCard } from '../components/NeedHelpCard'
import { ReportIssueCard } from '../components/ReportIssueCard'
import { formatBytes } from '../lib/format'
import { TIER_ORDER, effectiveTier, isInGracePeriod } from '../lib/plans'

export function BillingPage() {
  const { data: subscription, isLoading: subscriptionLoading } = useSubscription()
  const { data: plans, isLoading: plansLoading } = usePlans()
  const checkout = useCheckout()
  const changePlan = useChangePlan()
  const portal = usePortal()
  const [searchParams] = useSearchParams()
  const checkoutResult = searchParams.get('checkout')

  if (subscriptionLoading || plansLoading || !subscription || !plans) {
    return (
      <div className="pg">
        <GridPattern cellSize={28} className="pg-grid" />
        <div className="pg-body bl-skel">
          <PageHead
            kicker="Billing"
            title="Billing"
            subtitle="Manage your plan, usage, and payment details."
            actions={
              <Link to="/app" className="btn btn-outline btn-sm">
                <ArrowLeftIcon className="w-3.5 h-3.5" />
                Back to workspaces
              </Link>
            }
          />
          <div className="bl-layout">
            <div className="bl-main">
              <div className="plans">
                {[0, 1, 2].map((index) => (
                  <div key={index} className="skeleton" style={{ height: 300 }} />
                ))}
              </div>
              <div className="skeleton" style={{ height: 170 }} />
            </div>
            <div className="bl-aside">
              <div className="skeleton" style={{ height: 260 }} />
              <div className="skeleton" style={{ height: 140 }} />
            </div>
          </div>
        </div>
      </div>
    )
  }

  const featuredTier = plans.find((plan) => plan.tier === 'pro')?.tier

  return (
    <div className="pg">
      <GridPattern cellSize={28} className="pg-grid" />

      <div className="pg-body">
        <PageHead
          kicker="Billing"
          title="Billing"
          subtitle="Manage your plan, usage, and payment details."
          actions={
            <>
              <Link to="/app" className="btn btn-outline btn-sm">
                <ArrowLeftIcon className="w-3.5 h-3.5" />
                Back to workspaces
              </Link>
              {subscription.tier !== 'free' && (
                <Button variant="outline" size="sm" onClick={() => portal.mutate()} loading={portal.isPending}>
                  {portal.isPending ? 'Opening…' : 'Manage billing'}
                </Button>
              )}
            </>
          }
        />

        {checkoutResult === 'cancel' && (
          <div className="note-bar rise">
            <AlertIcon />
            Checkout was cancelled.
          </div>
        )}
        {subscription.status === 'past_due' && (
          <div className="note-bar rise">
            <AlertIcon />
            {isInGracePeriod(subscription)
              ? `Your last payment failed. Your ${subscription.tier} plan stays active until ${new Date(subscription.grace_period_ends_at as string).toLocaleDateString()}. Update your payment method before then to avoid dropping to Free limits.`
              : 'Your last payment failed and the grace period has ended, so Free limits apply. Update your payment method to restore your plan.'}
          </div>
        )}

        {subscription.over_quota_deadline && (
          <div className="note-bar rise">
            <AlertIcon />
            {subscription.read_only
              ? `Your usage is over the ${effectiveTier(subscription)} plan limits and the cleanup period has ended, so your workspaces are read-only. Delete workspaces or datasets to get back under the limits, or upgrade your plan.`
              : `Your usage is over the ${effectiveTier(subscription)} plan limits. Get back under the limits by ${new Date(subscription.over_quota_deadline).toLocaleDateString()}, or your workspaces become read-only. You can still view, export and delete data.`}
          </div>
        )}

        <div className="bl-layout">
          <div className="bl-main">
            <div className="plans stagger">
              {plans.map((plan) => (
                <PlanCard
                  key={plan.tier}
                  plan={plan}
                  featured={plan.tier === featuredTier}
                  isCurrent={subscription.tier === plan.tier}
                  isDowngrade={TIER_ORDER.indexOf(plan.tier) < TIER_ORDER.indexOf(subscription.tier)}
                  onUpgrade={() => (subscription.tier === 'free' ? checkout.mutate(plan.tier) : changePlan.mutate(plan.tier))}
                  isUpgrading={
                    (checkout.isPending && checkout.variables === plan.tier) ||
                    (changePlan.isPending && changePlan.variables === plan.tier)
                  }
                />
              ))}
            </div>

            <section className="panel usage rise">
              <h3>Usage</h3>
              <div className="usage-grid">
                <UsageMeter label="Workspaces" used={subscription.workspace_count} max={subscription.max_workspaces} formatValue={(value) => String(value)} />
                <UsageMeter label="Storage" used={subscription.storage_used_bytes} max={subscription.max_total_storage_bytes} formatValue={formatBytes} />
                <UsageStat label="Max file size" value={formatBytes(subscription.max_resource_size_bytes)} description="Largest single dataset you can upload" />
                <UsageStat label="Concurrent runs" value={String(subscription.max_active_runs)} description="Runs that can be queued or running at once" />
                <UsageStat label="Memory per run" value={formatBytes(subscription.max_run_memory_bytes)} description="A run exceeding this is stopped" />
                <UsageStat label="Max export size" value={formatBytes(subscription.max_export_bytes)} description="Largest dataset you can export" />
              </div>
            </section>
          </div>

          <aside className="bl-aside rise">
            <NeedHelpCard />
            <ReportIssueCard />
          </aside>
        </div>
      </div>
    </div>
  )
}
