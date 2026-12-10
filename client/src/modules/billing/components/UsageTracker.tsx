import { Link, useParams } from 'react-router-dom'
import { ArrowRightIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'
import { useWorkspacePlan } from '../hooks-workspace-plan'
import { formatBytes } from '../lib/format'

const NEAR_LIMIT = 80

function percentOf(used: number, max: number) {
  return max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0
}

export function UsageTracker() {
  const { t } = useLocale()
  const { id: activeId } = useParams<{ id: string }>()
  const { subscription: sub, isShared: sharedWorkspace } = useWorkspacePlan(activeId)

  if (!sub) return <span className="usage-chip skel" aria-hidden="true" />

  const wsPct = percentOf(sub.workspace_count, sub.max_workspaces)
  const stPct = percentOf(sub.storage_used_bytes, sub.max_total_storage_bytes)
  const near = wsPct >= NEAR_LIMIT || stPct >= NEAR_LIMIT
  const summary = t(
    `Gói ${sub.tier}${sharedWorkspace ? ' của chủ Workspace' : ''}: ${sub.workspace_count}/${sub.max_workspaces} Workspace, đã dùng ${formatBytes(sub.storage_used_bytes)}/${formatBytes(sub.max_total_storage_bytes)} lưu trữ`,
    `${sharedWorkspace ? "Owner's " : ''}${sub.tier} plan: ${sub.workspace_count}/${sub.max_workspaces} workspaces, ${formatBytes(sub.storage_used_bytes)} of ${formatBytes(sub.max_total_storage_bytes)} storage`,
  )

  const content = (
    <>
      <span className="uc-plan">{sub.tier}</span>
      <span className="uc-item">
        <i className={cn('uc-bar', wsPct >= NEAR_LIMIT && 'low')}>
          <b style={{ width: `${wsPct}%` }} />
        </i>
        <em>
          {sub.workspace_count}/{sub.max_workspaces} ws
        </em>
      </span>
      <span className="uc-item">
        <i className={cn('uc-bar', stPct >= NEAR_LIMIT && 'low')}>
          <b style={{ width: `${stPct}%` }} />
        </i>
        <em>
          {formatBytes(sub.storage_used_bytes)}/{formatBytes(sub.max_total_storage_bytes)}
        </em>
      </span>
    </>
  )

  if (sharedWorkspace) {
    return (
      <span className={cn('usage-chip tip-host', near && 'warn')} data-tip={t('Gói của chủ Workspace', "Workspace owner's plan")} data-side="bottom" aria-label={summary}>
        {content}
      </span>
    )
  }

  return (
    <Link
      to="/billing"
      className={cn('usage-chip tip-host', near && 'warn')}
      data-tip={near ? t('Sắp hết hạn mức — xem các gói', 'Near your limit — view plans') : t('Hạn mức & gói', 'Usage & plan')}
      data-side="bottom"
      aria-label={summary}
    >
      {content}
      <ArrowRightIcon className="uc-go" />
    </Link>
  )
}
