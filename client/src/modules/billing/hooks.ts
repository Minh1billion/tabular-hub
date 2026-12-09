import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useFeatures } from '@/modules/features/hooks'
import { changePlan, createCheckoutSession, createPortalSession, getPlans, getSubscription, getWorkspaceSubscription } from './api'

export const subscriptionQueryKey = ['billing', 'subscription'] as const
export const workspaceSubscriptionQueryKey = (workspaceId: string) => ['billing', 'subscription', 'workspace', workspaceId] as const
export const plansQueryKey = ['billing', 'plans'] as const

export function usePlans() {
  const { billing_enabled } = useFeatures()
  return useQuery({
    queryKey: plansQueryKey,
    queryFn: getPlans,
    enabled: billing_enabled,
  })
}

export function useSubscription() {
  const { billing_enabled } = useFeatures()
  return useQuery({
    queryKey: subscriptionQueryKey,
    queryFn: getSubscription,
    enabled: billing_enabled,
  })
}

export function useWorkspaceSubscription(workspaceId: string | undefined) {
  const { billing_enabled } = useFeatures()
  return useQuery({
    queryKey: workspaceSubscriptionQueryKey(workspaceId ?? ''),
    queryFn: () => getWorkspaceSubscription(workspaceId ?? ''),
    enabled: billing_enabled && Boolean(workspaceId),
  })
}

export function useCheckout() {
  return useMutation({
    mutationFn: createCheckoutSession,
    onSuccess: ({ url }) => {
      window.location.href = url
    },
  })
}

export function useChangePlan() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: changePlan,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['billing'] })
    },
  })
}

export function usePortal() {
  return useMutation({
    mutationFn: createPortalSession,
    onSuccess: ({ url }) => {
      window.location.href = url
    },
  })
}