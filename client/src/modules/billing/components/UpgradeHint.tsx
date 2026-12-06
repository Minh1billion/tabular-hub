import { Link } from 'react-router-dom'
import { BoltIcon } from '@/shared/components/ui/icons'
import { cn } from '@/shared/lib/cn'
import { usePlans } from '../hooks'
import { LimitReason, describeLimit, effectiveTier, isSubscriptionActive, limitValue, nextPlan } from '../lib/plans'
import { Subscription } from '../types'

interface UpgradeHintProps {
  reason: LimitReason
  subscription: Subscription
  ownerPlan?: boolean
  onNavigate?: () => void
  className?: string
}

export function UpgradeHint({ reason, subscription, ownerPlan = false, onNavigate, className }: UpgradeHintProps) {
  const { data: plans } = usePlans()
  if (!plans) return null

  const target = nextPlan(plans, effectiveTier(subscription))
  if (!target) return null
  if (limitValue(reason, target) <= limitValue(reason, subscription)) return null

  const paymentIssue = !isSubscriptionActive(subscription) && subscription.tier !== 'free'
  const status = subscription.status.replace(/_/g, ' ')
  const benefit = describeLimit(reason, limitValue(reason, target))

  let message: string
  let linkLabel: string | null = null

  if (ownerPlan) {
    message = paymentIssue
      ? `The workspace owner's subscription is ${status}, so Free limits apply.`
      : `Ask the workspace owner to upgrade to ${target.label} for ${benefit}.`
  } else if (paymentIssue) {
    message = `Your ${subscription.tier} subscription is ${status}, so Free limits apply. Update your billing to restore your plan.`
    linkLabel = 'Manage billing'
  } else {
    message = `Upgrade to ${target.label} for ${benefit}.`
    linkLabel = 'View plans'
  }

  return (
    <div className={cn('upgrade-hint', className)}>
      <BoltIcon />
      <span>
        {message}
        {linkLabel && (
          <>
            {' '}
            <Link to="/billing" onClick={onNavigate}>
              {linkLabel}
            </Link>
          </>
        )}
      </span>
    </div>
  )
}
