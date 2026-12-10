import { Link, useSearchParams } from 'react-router-dom'
import { GridPattern } from '@/shared/components/ui/GridPattern'
import { PageHead } from '@/shared/components/ui/PageHead'
import { Button } from '@/shared/components/ui/Button'
import { AlertIcon, ArrowLeftIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { useChangePlan, useCheckout, usePlans, usePortal, useSubscription } from '../hooks'
import { PlanCard } from '../components/PlanCard'
import { UsageMeter } from '../components/UsageMeter'
import { UsageStat } from '../components/UsageStat'
import { NeedHelpCard } from '../components/NeedHelpCard'
import { ReportIssueCard } from '../components/ReportIssueCard'
import { formatBytes } from '../lib/format'
import { TIER_ORDER, effectiveTier, isInGracePeriod } from '../lib/plans'

export function BillingPage() {
  const { t, dateLocale } = useLocale()
  const { data: subscription, isLoading: subscriptionLoading } = useSubscription()
  const { data: plans, isLoading: plansLoading } = usePlans()
  const checkout = useCheckout()
  const changePlan = useChangePlan()
  const portal = usePortal()
  const [searchParams] = useSearchParams()
  const checkoutResult = searchParams.get('checkout')

  const headKicker = t('Thanh toán', 'Billing')
  const headTitle = t('Gói & Thanh toán', 'Billing')
  const headSub = t('Quản lý gói dịch vụ, hạn mức sử dụng và thông tin thanh toán.', 'Manage your plan, usage, and payment details.')

  if (subscriptionLoading || plansLoading || !subscription || !plans) {
    return (
      <div className="pg">
        <GridPattern cellSize={28} className="pg-grid" />
        <div className="pg-body bl-skel">
          <PageHead
            kicker={headKicker}
            title={headTitle}
            subtitle={headSub}
            actions={
              <Link to="/app" className="btn btn-outline btn-sm">
                <ArrowLeftIcon className="w-3.5 h-3.5" />
                {t('Quay lại Workspaces', 'Back to workspaces')}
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
          kicker={headKicker}
          title={headTitle}
          subtitle={headSub}
          actions={
            <>
              <Link to="/app" className="btn btn-outline btn-sm">
                <ArrowLeftIcon className="w-3.5 h-3.5" />
                {t('Quay lại Workspaces', 'Back to workspaces')}
              </Link>
              {subscription.tier !== 'free' && (
                <Button variant="outline" size="sm" onClick={() => portal.mutate()} loading={portal.isPending}>
                  {portal.isPending ? t('Đang mở…', 'Opening…') : t('Quản lý thanh toán', 'Manage billing')}
                </Button>
              )}
            </>
          }
        />

        {checkoutResult === 'cancel' && (
          <div className="note-bar rise">
            <AlertIcon />
            {t('Giao dịch thanh toán đã được hủy.', 'Checkout was cancelled.')}
          </div>
        )}
        {subscription.status === 'past_due' && (
          <div className="note-bar rise">
            <AlertIcon />
            {isInGracePeriod(subscription)
              ? t(
                  `Lần thanh toán gần nhất thất bại. Gói ${subscription.tier} của bạn vẫn duy trì đến ${new Date(subscription.grace_period_ends_at as string).toLocaleDateString(dateLocale)}. Vui lòng cập nhật phương thức thanh toán trước thời điểm đó để tránh bị hạ về hạn mức gói Free.`,
                  `Your last payment failed. Your ${subscription.tier} plan stays active until ${new Date(subscription.grace_period_ends_at as string).toLocaleDateString(dateLocale)}. Update your payment method before then to avoid dropping to Free limits.`,
                )
              : t(
                  'Lần thanh toán gần nhất thất bại và thời gian gia hạn đã kết thúc, nên hạn mức gói Free đang được áp dụng. Vui lòng cập nhật phương thức thanh toán để khôi phục gói của bạn.',
                  'Your last payment failed and the grace period has ended, so Free limits apply. Update your payment method to restore your plan.',
                )}
          </div>
        )}

        {subscription.over_quota_deadline && (
          <div className="note-bar rise">
            <AlertIcon />
            {subscription.read_only
              ? t(
                  `Mức sử dụng của bạn đang vượt hạn mức gói ${effectiveTier(subscription)} và thời gian dọn dẹp đã hết, nên các Workspace chuyển sang chế độ chỉ đọc. Hãy xóa bớt Workspace hoặc dataset để về dưới hạn mức, hoặc nâng cấp gói.`,
                  `Your usage is over the ${effectiveTier(subscription)} plan limits and the cleanup period has ended, so your workspaces are read-only. Delete workspaces or datasets to get back under the limits, or upgrade your plan.`,
                )
              : t(
                  `Mức sử dụng của bạn đang vượt hạn mức gói ${effectiveTier(subscription)}. Vui lòng dọn dẹp về dưới hạn mức trước ngày ${new Date(subscription.over_quota_deadline).toLocaleDateString(dateLocale)}, nếu không các Workspace sẽ chuyển sang chỉ đọc (bạn vẫn có thể xem, xuất và xóa dữ liệu).`,
                  `Your usage is over the ${effectiveTier(subscription)} plan limits. Get back under the limits by ${new Date(subscription.over_quota_deadline).toLocaleDateString(dateLocale)}, or your workspaces become read-only. You can still view, export and delete data.`,
                )}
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
              <h3>{t('Mức sử dụng', 'Usage')}</h3>
              <div className="usage-grid">
                <UsageMeter label="Workspaces" used={subscription.workspace_count} max={subscription.max_workspaces} formatValue={(value) => String(value)} />
                <UsageMeter label={t('Lưu trữ', 'Storage')} used={subscription.storage_used_bytes} max={subscription.max_total_storage_bytes} formatValue={formatBytes} />
                <UsageStat
                  label={t('Dung lượng file tối đa', 'Max file size')}
                  value={formatBytes(subscription.max_resource_size_bytes)}
                  description={t('Kích thước tối đa cho một dataset tải lên', 'Largest single dataset you can upload')}
                />
                <UsageStat
                  label={t('Số lượt chạy đồng thời', 'Concurrent runs')}
                  value={String(subscription.max_active_runs)}
                  description={t('Số lượt chạy có thể xếp hàng hoặc thực thi cùng lúc', 'Runs that can be queued or running at once')}
                />
                <UsageStat
                  label={t('Bộ nhớ mỗi lượt chạy', 'Memory per run')}
                  value={formatBytes(subscription.max_run_memory_bytes)}
                  description={t('Lượt chạy vượt mức RAM này sẽ bị dừng lại', 'A run exceeding this is stopped')}
                />
                <UsageStat
                  label={t('Kích thước xuất tối đa', 'Max export size')}
                  value={formatBytes(subscription.max_export_bytes)}
                  description={t('Kích thước tối đa của dataset khi xuất ra', 'Largest dataset you can export')}
                />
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
