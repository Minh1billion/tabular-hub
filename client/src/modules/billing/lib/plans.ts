import { ApiError } from '@/shared/lib/api-client'
import { tr } from '@/shared/lib/i18n'
import { Plan, PlanTier, Subscription } from '../types'
import { formatBytes } from './format'

export const TIER_ORDER: PlanTier[] = ['free', 'pro', 'team']

export type LimitReason = 'workspaces' | 'file-size' | 'storage'

type PlanLimits = Pick<Plan, 'max_workspaces' | 'max_resource_size_bytes' | 'max_total_storage_bytes'>

const LIMIT_FIELD = {
  workspaces: 'max_workspaces',
  'file-size': 'max_resource_size_bytes',
  storage: 'max_total_storage_bytes',
} as const

export function isInGracePeriod(subscription: Pick<Subscription, 'status' | 'grace_period_ends_at'>): boolean {
  return (
    subscription.status === 'past_due' &&
    subscription.grace_period_ends_at !== null &&
    new Date(subscription.grace_period_ends_at).getTime() > Date.now()
  )
}

export function isSubscriptionActive(subscription: Pick<Subscription, 'status' | 'grace_period_ends_at'>): boolean {
  return subscription.status === 'active' || subscription.status === 'trialing' || isInGracePeriod(subscription)
}

export function effectiveTier(subscription: Subscription): PlanTier {
  return isSubscriptionActive(subscription) ? subscription.tier : 'free'
}

export function nextPlan(plans: Plan[], tier: PlanTier): Plan | null {
  const index = TIER_ORDER.indexOf(tier)
  if (index < 0) return null
  const nextTier = TIER_ORDER[index + 1]
  return nextTier ? (plans.find((plan) => plan.tier === nextTier) ?? null) : null
}

export function limitValue(reason: LimitReason, limits: PlanLimits): number {
  return limits[LIMIT_FIELD[reason]]
}

export function describeLimit(reason: LimitReason, value: number): string {
  if (reason === 'workspaces') return tr(`${value} Workspace`, `${value} workspace${value === 1 ? '' : 's'}`)
  if (reason === 'file-size') return tr(`tối đa ${formatBytes(value)} mỗi file`, `up to ${formatBytes(value)} per file`)
  return tr(`tổng dung lượng lưu trữ ${formatBytes(value)}`, `${formatBytes(value)} of total storage`)
}

export function limitReasonFromError(error: unknown): LimitReason | null {
  if (!(error instanceof ApiError)) return null
  if (error.code === 'workspace_limit_exceeded' || error.status === 402) return 'workspaces'
  if (error.code === 'file_too_large') return 'file-size'
  if (error.code === 'storage_limit_exceeded') return 'storage'
  return null
}
