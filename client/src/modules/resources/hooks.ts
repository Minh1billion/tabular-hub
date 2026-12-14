import { useCallback, useRef, useState } from 'react'
import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { deleteResource, exportDownloadUrl, exportResource, importResource, listResources, previewResource } from './api'
import { ExportResourcePayload, ImportResourcePayload } from './types'
import { workspacesQueryKey } from '@/modules/workspace/hooks'
import { getRun } from '@/modules/runs/api'
import { ApiError } from '@/shared/lib/api-client'
import { TERMINAL_RUN_EVENTS } from '@/modules/runs/types'

export const resourcesQueryKey = (workspaceId: string) => ['workspaces', workspaceId, 'resources'] as const
export const resourcePreviewQueryKey = (workspaceId: string, key: string, limit: number, offset: number) =>
  ['workspaces', workspaceId, 'resources', key, limit, offset] as const

const IMPORT_WATCH_INTERVAL_MS = 1500
const IMPORT_WATCH_TIMEOUT_MS = 5 * 60_000

function refreshResourcesWhenRunEnds(queryClient: QueryClient, workspaceId: string, runId: string) {
  const startedAt = Date.now()
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: resourcesQueryKey(workspaceId) })
    queryClient.invalidateQueries({ queryKey: workspacesQueryKey, exact: true })
  }
  const tick = async () => {
    try {
      const run = await getRun(workspaceId, runId)
      if ((TERMINAL_RUN_EVENTS as readonly string[]).includes(run.status)) {
        refresh()
        return
      }
    } catch {
    }
    if (Date.now() - startedAt < IMPORT_WATCH_TIMEOUT_MS) setTimeout(tick, IMPORT_WATCH_INTERVAL_MS)
    else refresh()
  }
  setTimeout(tick, IMPORT_WATCH_INTERVAL_MS)
}

export function useResources(workspaceId: string) {
  return useQuery({
    queryKey: resourcesQueryKey(workspaceId),
    queryFn: () => listResources(workspaceId),
    enabled: Boolean(workspaceId),
  })
}

export function useResourcePreview(workspaceId: string, key: string, limit: number, offset: number) {
  return useQuery({
    queryKey: resourcePreviewQueryKey(workspaceId, key, limit, offset),
    queryFn: () => previewResource(workspaceId, key, limit, offset),
    enabled: Boolean(workspaceId) && Boolean(key),
  })
}

export function useRefreshResources(workspaceId: string) {
  const queryClient = useQueryClient()
  return useCallback(() => {
    queryClient.invalidateQueries({ queryKey: resourcesQueryKey(workspaceId) })
    queryClient.invalidateQueries({ queryKey: workspacesQueryKey, exact: true })
  }, [queryClient, workspaceId])
}

export function useImportResource(workspaceId: string) {
  const queryClient = useQueryClient()
  const [progress, setProgress] = useState(0)
  const abortControllerRef = useRef<AbortController | null>(null)
  const attemptRef = useRef<{ fingerprint: string; key: string } | null>(null)

  const mutation = useMutation({
    mutationFn: (payload: ImportResourcePayload) => {
      abortControllerRef.current?.abort()
      const controller = new AbortController()
      abortControllerRef.current = controller
      setProgress(0)
      const fingerprint = [
        payload.key,
        payload.format,
        payload.overwrite,
        payload.file.name,
        payload.file.size,
        payload.file.lastModified,
      ].join('|')
      if (attemptRef.current?.fingerprint !== fingerprint) {
        attemptRef.current = { fingerprint, key: crypto.randomUUID() }
      }
      return importResource(workspaceId, payload, attemptRef.current.key, setProgress, controller.signal)
    },
    onSuccess: (run) => {
      attemptRef.current = null
      refreshResourcesWhenRunEnds(queryClient, workspaceId, run.id)
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) attemptRef.current = null
    },
  })

  const abort = useCallback(() => {
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    mutation.reset()
    setProgress(0)
  }, [mutation])

  return { ...mutation, progress, abort }
}

export function useDeleteResource(workspaceId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (key: string) => deleteResource(workspaceId, key),
    onSuccess: (_, key) => {
      queryClient.removeQueries({ queryKey: [...resourcesQueryKey(workspaceId), key] })
      queryClient.invalidateQueries({ queryKey: resourcesQueryKey(workspaceId) })
      queryClient.invalidateQueries({ queryKey: workspacesQueryKey, exact: true })
    },
  })
}

export function useExportResource(workspaceId: string, key: string) {
  const attemptRef = useRef<{ fingerprint: string; key: string } | null>(null)

  return useMutation({
    mutationFn: (payload: ExportResourcePayload) => {
      const fingerprint = `${key}:${payload.format}`
      if (attemptRef.current?.fingerprint !== fingerprint) {
        attemptRef.current = { fingerprint, key: crypto.randomUUID() }
      }
      return exportResource(workspaceId, key, payload, attemptRef.current.key)
    },
    onSuccess: () => {
      attemptRef.current = null
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) attemptRef.current = null
    },
  })
}

export function useExportDownloadUrl(
  workspaceId: string,
  key: string,
  runId: string | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ['workspaces', workspaceId, 'resources', key, 'export', runId, 'download'] as const,
    queryFn: () => exportDownloadUrl(workspaceId, key, runId!),
    enabled: Boolean(workspaceId) && Boolean(key) && Boolean(runId) && enabled,
    refetchOnWindowFocus: false,
  })
}