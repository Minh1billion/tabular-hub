import { useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { cancelRun, createRun, getRun, listRuns, validateSpec } from './api'
import { Run } from './types'
import { ApiError } from '@/shared/lib/api-client'
import { workspacesQueryKey } from '@/modules/workspace/hooks'

export function useValidateSpec(workspaceId: string) {
  return useMutation({
    mutationFn: (spec: Record<string, unknown>) => validateSpec(workspaceId, spec),
  })
}

export interface UseRunsParams {
  limit?: number
  offset?: number
  status?: string
  kind?: string
}

export function useRuns(
  workspaceId: string,
  paramsOrLimit: UseRunsParams | number = 20,
  offsetArg: number = 0,
  statusArg?: string,
  kindArg?: string,
) {
  const params: UseRunsParams =
    typeof paramsOrLimit === 'object'
      ? paramsOrLimit
      : { limit: paramsOrLimit, offset: offsetArg, status: statusArg, kind: kindArg }

  const { limit = 20, offset = 0, status, kind } = params

  return useQuery({
    queryKey: ['workspaces', workspaceId, 'runs', { limit, offset, status, kind }],
    queryFn: () => listRuns(workspaceId, { limit, offset, status, kind }),
    enabled: Boolean(workspaceId),
    placeholderData: (previous) => previous,
    refetchInterval: (query) => {
      const data = query.state.data as Run[] | undefined
      const hasActive = data?.some((r) => ['queued', 'running', 'cancelling', 'pending_upload'].includes(r.status))
      return hasActive ? 2000 : 5000
    },
  })
}

export function useRun(workspaceId: string, runId: string | undefined) {
  return useQuery({
    queryKey: ['workspaces', workspaceId, 'runs', runId],
    queryFn: () => getRun(workspaceId, runId as string),
    enabled: Boolean(workspaceId && runId),
    retry: false,
    refetchInterval: (query) => {
      const run = query.state.data as Run | undefined
      const isRunning = run && ['queued', 'running', 'cancelling', 'pending_upload'].includes(run.status)
      return isRunning ? 2000 : false
    },
  })
}

export function useCreateRun(workspaceId: string) {
  const queryClient = useQueryClient()
  const attemptRef = useRef<{ fingerprint: string; key: string } | null>(null)

  return useMutation({
    mutationFn: (spec: Record<string, unknown>) => {
      const fingerprint = JSON.stringify(spec)
      if (attemptRef.current?.fingerprint !== fingerprint) {
        attemptRef.current = { fingerprint, key: crypto.randomUUID() }
      }
      return createRun(workspaceId, spec, attemptRef.current.key)
    },
    onSuccess: () => {
      attemptRef.current = null
      queryClient.invalidateQueries({ queryKey: ['workspaces', workspaceId, 'runs'] })
      queryClient.invalidateQueries({ queryKey: workspacesQueryKey, exact: true })
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) attemptRef.current = null
    },
  })
}

export function useCancelRun(workspaceId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (runId: string) => cancelRun(workspaceId, runId),
    onSuccess: (run) => {
      queryClient.setQueryData(['workspaces', workspaceId, 'runs', run.id], run)
      queryClient.setQueryData(['workspaces', workspaceId, 'runs', run.id, 'status'], run)
      queryClient.invalidateQueries({ queryKey: ['workspaces', workspaceId, 'runs'] })
      queryClient.invalidateQueries({ queryKey: workspacesQueryKey, exact: true })
    },
  })
}