import { Badge } from '@/shared/components/ui/Badge'
import { Button } from '@/shared/components/ui/Button'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'
import { formatBytesCompact, formatPriceCompact } from '../lib/format'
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
  const intervalLabel = plan.interval === 'month' ? t('tháng', 'mo') : plan.interval === 'year' ? t('năm', 'yr') : plan.interval

  const rows: { label: string; hint: string; value: string }[] = [
    {
      label: 'Workspaces',
      hint: t('Số Workspace có thể tạo', 'Workspaces you can create'),
      value: String(plan.max_workspaces),
    },
    {
      label: t('Mỗi file', 'Per file'),
      hint: t('Kích thước tối đa của một dataset tải lên', 'Largest single dataset you can upload'),
      value: formatBytesCompact(plan.max_resource_size_bytes),
    },
    {
      label: t('Lưu trữ', 'Storage'),
      hint: t('Tổng dung lượng lưu trữ', 'Total storage'),
      value: formatBytesCompact(plan.max_total_storage_bytes),
    },
    {
      label: t('Chạy song song', 'Parallel runs'),
      hint: t('Số lượt chạy có thể xếp hàng hoặc thực thi cùng lúc', 'Runs that can be queued or running at once'),
      value: String(plan.max_active_runs),
    },
    {
      label: t('RAM mỗi lượt', 'RAM per run'),
      hint: t('Lượt chạy vượt mức RAM này sẽ bị dừng lại', 'A run exceeding this is stopped'),
      value: formatBytesCompact(plan.max_run_memory_bytes),
    },
    {
      label: t('Xuất tối đa', 'Max export'),
      hint: t('Kích thước tối đa của dataset khi xuất ra', 'Largest dataset you can export'),
      value: formatBytesCompact(plan.max_export_bytes),
    },
  ]

  const included = t('Đã bao gồm', 'Included')
  const currentLabel = t('Hiện tại', 'Current')

  return (
    <article className={cn('plan', isCurrent && 'current', featured && !isCurrent && 'featured')} style={{ ['--accent' as string]: TIER_ACCENT[plan.tier] }}>
      {featured && !isCurrent && <span className="plan-badge">{t('Phổ biến', 'Popular')}</span>}

      <header className="plan-head">
        <span className="plan-ico">
          <TierIcon tier={plan.tier} />
        </span>
        <h3>{plan.label}</h3>
        {isCurrent && <Badge tone="success">{currentLabel}</Badge>}
      </header>

      <div className="price">
        {formatPriceCompact(plan.price_cents, plan.currency)}
        {intervalLabel && <small>/{intervalLabel}</small>}
      </div>

      <dl className="plan-specs">
        {rows.map((row) => (
          <div key={row.label} title={row.hint}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>

      {plan.tier === 'free' ? (
        <Button variant="outline" disabled>
          {isCurrent ? currentLabel : included}
        </Button>
      ) : (
        <Button variant={isCurrent || isDowngrade ? 'outline' : 'primary'} disabled={isCurrent || isDowngrade} loading={isUpgrading} onClick={onUpgrade}>
          {isCurrent ? currentLabel : isDowngrade ? included : t('Nâng cấp', 'Upgrade')}
        </Button>
      )}
    </article>
  )
}
