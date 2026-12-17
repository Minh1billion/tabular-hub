export type PlanTier = 'free' | 'pro' | 'team'

export interface Plan {
  tier: PlanTier
  label: string
  price_cents: number
  currency: string
  interval: string | null
  max_workspaces: number
  max_resource_size_bytes: number
  max_total_storage_bytes: number
  max_active_runs: number
  max_run_memory_bytes: number
  max_run_spill_bytes: number
  max_export_bytes: number
}

export interface Subscription {
  tier: PlanTier
  status: string
  current_period_end: string | null
  cancel_at_period_end: boolean
  grace_period_ends_at: string | null
  over_quota_deadline: string | null
  read_only: boolean
  max_workspaces: number
  workspace_count: number
  max_resource_size_bytes: number
  max_total_storage_bytes: number
  max_active_runs: number
  max_run_memory_bytes: number
  max_run_spill_bytes: number
  max_export_bytes: number
  storage_used_bytes: number
}