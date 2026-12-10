import { Badge } from '@/shared/components/ui/Badge'
import { Button } from '@/shared/components/ui/Button'
import { CheckIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'
import { formatBytes, formatPrice } from '../lib/format'
import { TIER_ACCENT, TierIcon } from '../lib/plan-icons'
import { Plan } from '../types'

interface PlanCardProps {
  plan: Plan
  isCurrent: boolean
  isDowngrade: boolean
  featured?: boolean
  onUpgrade: () => void
  isUpgrading: boolean
}

export function PlanCard({ plan, isCurrent, isDowngrade, featured, onUpgrade, isUpgrading }: PlanCardProps) {
  const { t } = useLocale()
  const intervalLabel = plan.interval === 'month' ? t('tháng', 'month') : plan.interval === 'year' ? t('năm', 'year') : plan.interval

  return (
    <article className={cn('plan', isCurrent && 'current', featured && !isCurrent && 'featured')} style={{ ['--accent' as string]: TIER_ACCENT[plan.tier] }}>
      {featured && !isCurrent && <span className="plan-badge">{t('Phổ biến', 'Popular')}</span>}

      <div className="plan-top">
        <span className="plan-ico">
          <TierIcon tier={plan.tier} />
        </span>
        {isCurrent && <Badge tone="success">{t('Gói hiện tại', 'Current plan')}</Badge>}
      </div>

      <div>
        <h3>{plan.label}</h3>
        <span className="price">
          {formatPrice(plan.price_cents, plan.currency)}
          {intervalLabel && <small>/{intervalLabel}</small>}
        </span>
      </div>

      <ul>
        <li>
          <CheckIcon />
          {t(`${plan.max_workspaces} Workspace`, `${plan.max_workspaces} workspace${plan.max_workspaces > 1 ? 's' : ''}`)}
        </li>
        <li>
          <CheckIcon />
          {t(`Tối đa ${formatBytes(plan.max_resource_size_bytes)} mỗi file`, `Up to ${formatBytes(plan.max_resource_size_bytes)} per file`)}
        </li>
        <li>
          <CheckIcon />
          {t(`Tổng lưu trữ ${formatBytes(plan.max_total_storage_bytes)}`, `${formatBytes(plan.max_total_storage_bytes)} total storage`)}
        </li>
        <li>
          <CheckIcon />
          {t(`${plan.max_active_runs} lượt chạy đồng thời`, `${plan.max_active_runs} concurrent run${plan.max_active_runs > 1 ? 's' : ''}`)}
        </li>
        <li>
          <CheckIcon />
          {t(`${formatBytes(plan.max_run_memory_bytes)} RAM mỗi lượt chạy`, `${formatBytes(plan.max_run_memory_bytes)} memory per run`)}
        </li>
        <li>
          <CheckIcon />
          {t(`Xuất dữ liệu tối đa ${formatBytes(plan.max_export_bytes)}`, `Exports up to ${formatBytes(plan.max_export_bytes)}`)}
        </li>
      </ul>

      {plan.tier === 'free' ? (
        <Button variant="outline" disabled>
          {isCurrent ? t('Gói hiện tại', 'Current plan') : t('Đã bao gồm', 'Included')}
        </Button>
      ) : (
        <Button variant={isCurrent || isDowngrade ? 'outline' : 'primary'} disabled={isCurrent || isDowngrade} loading={isUpgrading} onClick={onUpgrade}>
          {isCurrent
            ? t('Gói hiện tại', 'Current plan')
            : isDowngrade
              ? t('Đã bao gồm', 'Included')
              : isUpgrading
                ? t('Đang chuyển hướng…', 'Redirecting…')
                : t(`Nâng cấp lên ${plan.label}`, `Upgrade to ${plan.label}`)}
        </Button>
      )}
    </article>
  )
}
