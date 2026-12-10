import { Link } from 'react-router-dom'
import { BoltIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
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
  const { t } = useLocale()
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
      ? t(
          `Gói thuê bao của chủ Workspace đang ở trạng thái ${status}, nên hạn mức gói Free được áp dụng.`,
          `The workspace owner's subscription is ${status}, so Free limits apply.`,
        )
      : t(
          `Hãy nhờ chủ Workspace nâng cấp lên gói ${target.label} để có ${benefit}.`,
          `Ask the workspace owner to upgrade to ${target.label} for ${benefit}.`,
        )
  } else if (paymentIssue) {
    message = t(
      `Gói ${subscription.tier} của bạn đang ở trạng thái ${status}, nên hạn mức gói Free được áp dụng. Hãy cập nhật thanh toán để khôi phục gói.`,
      `Your ${subscription.tier} subscription is ${status}, so Free limits apply. Update your billing to restore your plan.`,
    )
    linkLabel = t('Quản lý thanh toán', 'Manage billing')
  } else {
    message = t(`Nâng cấp lên gói ${target.label} để nhận ${benefit}.`, `Upgrade to ${target.label} for ${benefit}.`)
    linkLabel = t('Xem các gói', 'View plans')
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
