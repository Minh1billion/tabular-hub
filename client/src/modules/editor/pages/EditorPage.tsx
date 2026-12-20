import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useDebounce } from '@/shared/hooks/useDebounce'
import { useHold } from '@/shared/hooks/useHold'
import { useIsMobile } from '@/shared/hooks/useIsMobile'
import { useLocale } from '@/shared/hooks/useLocale'
import { tr } from '@/shared/lib/i18n'
import { ApiError } from '@/shared/lib/api-client'
import { Badge } from '@/shared/components/ui/Badge'
import { Button } from '@/shared/components/ui/Button'
import { AlertIcon, CompassIcon, CopyIcon, DownloadIcon, KeyboardIcon, PlayIcon, PlayOutlineIcon, ShareIcon, SlidersIcon, TableIcon, UploadIcon } from '@/shared/components/ui/icons'
import { IconButton } from '@/shared/components/ui/IconButton'
import { cn } from '@/shared/lib/cn'
import { useUpdateWorkspace, useWorkspace, workspaceQueryKey, workspacesQueryKey } from '@/modules/workspace/hooks'
import { getWorkspace } from '@/modules/workspace/api'
import { useCollab } from '@/modules/collab/hooks'
import { PresenceBar } from '@/modules/collab/components/PresenceBar'
import { userColor, userLabel } from '@/modules/collab/lib/colors'
import { mergeSpecs, specsEqual } from '@/modules/collab/lib/merge'
import { LockHolder, LockKind, LockTarget, lockKey } from '@/modules/collab/types'
import { ShareDialog } from '@/modules/workspace/components/ShareDialog'
import { useGraphSchema, useNodeLibrary } from '@/modules/editor/nodes/hooks'
import { useCreateRun, useRun, useValidateSpec } from '@/modules/runs/hooks'
import { ValidateResponse } from '@/modules/runs/types'
import { useRunOverlay } from '@/modules/runs/hooks-overlay'
import { RunOverlayChip } from '@/modules/runs/components/RunOverlayChip'
import { RunHistoryPanel } from '@/modules/runs/components/RunHistoryPanel'
import { resourcesQueryKey, useDeleteResource, useImportResource, useResources } from '@/modules/resources/hooks'
import { DatasetPreviewPanel } from '@/modules/resources/components/DatasetPreviewPanel'
import { TourBaseline, clearBaseline, loadBaseline, saveBaseline } from '@/modules/onboarding/baselineStore'
import { TourOverlay } from '@/modules/onboarding/TourOverlay'
import { useTour } from '@/modules/onboarding/useTour'
import { DATASET_KEY, PIPELINE_PARAMS, PIPELINE_TYPES, PipelineType, RESULT_KEY, SAMPLE_CSV, TOUR_STEPS, TourContext, TourStep, missingConnections, targetsOf } from '@/modules/onboarding/steps'
import { NODE_DROP_EVENT, NODE_TILE, NODE_WIDTH, PaletteDrop } from '@/modules/editor/nodes/lib/usePaletteDrag'
import { TopbarPortal } from '@/app/layouts/TopbarSlot'
import { ActionMenu, ActionMenuItem } from '@/app/layouts/components/ActionMenu'
import { Segmented } from '@/shared/components/ui/Segmented'
import { ContextMenuItem } from '@/shared/components/ui/ContextMenu'
import { HelpMenu } from '@/app/layouts/components/HelpMenu'
import { GraphSpec } from '../types'
import { Canvas, CanvasActions } from '../components/Canvas'
import { BottomPanel, BottomPanelTab } from '../components/BottomPanel'
import { ToolSidebar } from '../components/ToolSidebar'
import { FloatingInspector } from '../components/FloatingInspector'
import { ShortcutsDialog } from '../components/ShortcutsDialog'
import { bind } from '../shortcuts'
import { useHotkeys } from '@/shared/hooks/useHotkeys'
import { hasPendingFormula } from '../nodes/components/FormulaBuilder'
import { NodeInspector } from '../nodes/components/NodeInspector'
import { blockedNodes, inputsReady, isSourceType } from '../nodes/lib/source'
import { structuralIssues } from '../lib/graphRules'
import { InspectorTitle } from '../components/InspectorTitle'
import { categoryOf } from '../nodes/category'
import { shortErrorMessage } from '../lib/errors'
import { groupErrors } from '../lib/errorGroups'
import { parseImportedSpec } from '../lib/parseSpec'
import { ErrorsPanel, ValidationStatus } from '../components/ErrorsPanel'
import { useFeatures } from '@/modules/features/hooks'

const MAX_SAVE_FAILURES = 5
const NOTICE_MS = 4000

function emptySpec(name: string): GraphSpec {
  return { name, nodes: [], connections: [] }
}

function normalizeSpec(spec: GraphSpec): GraphSpec {
  return { name: spec.name, nodes: spec.nodes ?? [], connections: spec.connections ?? [] }
}

interface LockedElement {
  kind: LockKind
  id: string
}

export function EditorPage() {
  const { id } = useParams<{ id: string }>()
  const workspaceId = id ?? ''
  const isMobile = useIsMobile()
  const { t } = useLocale()
  const { data: workspace, isLoading, isError: workspaceFailed, error: workspaceError } = useWorkspace(workspaceId)
  const updateWorkspace = useUpdateWorkspace(workspaceId)
  const saving = useHold(updateWorkspace.isPending, 600)
  const { data: nodeLibrary, isPending: libraryPending } = useNodeLibrary(workspaceId)

  const queryClient = useQueryClient()
  const [spec, setSpec] = useState<GraphSpec | null>(null)
  const hydratedForRef = useRef<string | null>(null)
  const actionsRef = useRef<CanvasActions | null>(null)
  const latestSpecRef = useRef<GraphSpec | null>(null)
  const baseRef = useRef<{ spec: GraphSpec; version: number } | null>(null)
  const savingRef = useRef(false)
  const failuresRef = useRef(0)
  const lastValidatedRef = useRef<string | null>(null)
  const [saveTick, setSaveTick] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const validateSpec = useValidateSpec(workspaceId)
  const [validation, setValidation] = useState<ValidateResponse | null>(null)
  const validationSeqRef = useRef(0)
  const createRun = useCreateRun(workspaceId)
  const [activeRun, setActiveRun] = useState<{ id: string; status: string; baseline: GraphSpec } | null>(null)
  const [dismissedRunId, setDismissedRunId] = useState<string | null>(null)
  const { data: polledActiveRun } = useRun(workspaceId, activeRun?.id)
  const runStatus = polledActiveRun?.id === activeRun?.id ? polledActiveRun?.status ?? activeRun?.status : activeRun?.status
  const overlay = useRunOverlay(
    workspaceId,
    activeRun && activeRun.id !== dismissedRunId ? activeRun.id : undefined,
    runStatus,
    polledActiveRun,
    activeRun?.baseline ?? null,
    spec,
  )
  const runLockRef = useRef(false)
  const runBlocked =
    createRun.isPending || (runStatus !== undefined && ['queued', 'running', 'cancelling', 'pending_upload'].includes(runStatus))
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem('bottomPanel.isOpen') === 'true')
  const [tabId, setTabId] = useState(() => {
    const stored = localStorage.getItem('bottomPanel.tab')
    if (stored === 'run' || stored === 'history') return 'run'
    return stored === 'preview' ? 'preview' : 'errors'
  })
  const [previewKey, setPreviewKey] = useState<string | null>(() => localStorage.getItem(`toolSidebar.activeResourceKey:${workspaceId}`))
  const [focusNodeId, setFocusNodeId] = useState<string | null>(null)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [hoverNodeId, setHoverNodeId] = useState<string | null>(null)
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [showShare, setShowShare] = useState(false)
  const importInputRef = useRef<HTMLInputElement>(null)
  const { auth_enabled } = useFeatures()
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(() =>
    localStorage.getItem(`canvas.selectedNodeId:${workspaceId}`),
  )

  useEffect(() => localStorage.setItem('bottomPanel.isOpen', String(panelOpen)), [panelOpen])
  useEffect(() => localStorage.setItem('bottomPanel.tab', tabId), [tabId])
  useEffect(() => {
    if (selectedNodeId) localStorage.setItem(`canvas.selectedNodeId:${workspaceId}`, selectedNodeId)
    else localStorage.removeItem(`canvas.selectedNodeId:${workspaceId}`)
  }, [workspaceId, selectedNodeId])

  const { data: resourceList, isSuccess: resourcesLoaded } = useResources(workspaceId)
  const resourceKeys = resourceList?.keys ?? []

  useEffect(() => {
    if (previewKey) localStorage.setItem(`toolSidebar.activeResourceKey:${workspaceId}`, previewKey)
    else localStorage.removeItem(`toolSidebar.activeResourceKey:${workspaceId}`)
  }, [workspaceId, previewKey])

  useEffect(() => {
    if (!resourcesLoaded || !previewKey) return
    if (!resourceList.keys.includes(previewKey)) setPreviewKey(null)
  }, [resourcesLoaded, resourceList, previewKey])
  const tour = useTour()
  const tourAutoStartedRef = useRef(false)
  const currentTourStep = tour.active ? TOUR_STEPS[tour.stepIndex] : undefined

  const tourWasActiveRef = useRef(false)

  const deleteTourResource = useDeleteResource(workspaceId)
  const tourBaselineRef = useRef<TourBaseline | null>(null)

  useEffect(() => {
    if (!tour.active || tourBaselineRef.current) return
    const stored = loadBaseline(workspaceId)
    if (stored) {
      tourBaselineRef.current = stored
      return
    }
    if (!spec || !resourcesLoaded) return
    const baseline = { nodes: (latestSpecRef.current ?? spec).nodes.map((n) => n.id), resources: [...resourceKeys] }
    tourBaselineRef.current = baseline
    saveBaseline(workspaceId, baseline)
  }, [tour.active, spec, resourcesLoaded, workspaceId])

  useEffect(() => {
    if (!tourWasActiveRef.current || tour.active) {
      tourWasActiveRef.current = tour.active
      return
    }
    tourWasActiveRef.current = false
    actionsRef.current?.deselect()
    tourBaselineRef.current = null
    clearBaseline(workspaceId)
  }, [tour.active])

  function tourCreated() {
    const baseline = tourBaselineRef.current
    if (!baseline) return { nodes: [] as string[], resources: [] as string[] }
    const keep = new Set(baseline.nodes)
    const current = latestSpecRef.current ?? spec
    return {
      nodes: (current?.nodes ?? []).filter((n) => !keep.has(n.id)).map((n) => n.id),
      resources: [DATASET_KEY, RESULT_KEY].filter((key) => resourceKeys.includes(key) && !baseline.resources.includes(key)),
    }
  }

  const tourCreatedNow = tour.active ? tourCreated() : null
  const tourCanClean = Boolean(tourCreatedNow && (tourCreatedNow.nodes.length > 0 || tourCreatedNow.resources.length > 0))

  function cleanTour() {
    const created = tourCreated()
    actionsRef.current?.removeNodes(created.nodes)
    created.resources.forEach((key) => deleteTourResource.mutate(key))
  }

  function finishTour(cleanup: boolean) {
    if (cleanup) cleanTour()
    tour.goTo(TOUR_STEPS.length)
  }

  function stopTour(cleanup: boolean) {
    if (cleanup) cleanTour()
    tour.stop()
  }

  useEffect(() => {
    if (tourAutoStartedRef.current || !tour.isNew || !spec || !resourcesLoaded || workspace?.role === 'viewer') return
    tourAutoStartedRef.current = true
    if (spec.nodes.length === 0 && resourceKeys.length === 0) tour.start()
  }, [tour.isNew, spec, resourcesLoaded])

  const importSample = useImportResource(workspaceId)

  function fillTourParams(types: readonly PipelineType[] = PIPELINE_TYPES) {
    const current = latestSpecRef.current ?? spec
    if (!current) return
    for (const type of types) {
      const node = current.nodes.find((n) => n.type === type)
      if (node) actionsRef.current?.updateParams(node.id, PIPELINE_PARAMS[type])
    }
  }

  function importTourSample() {
    if (importSample.isPending || resourceKeys.includes(DATASET_KEY)) return
    const file = new File([SAMPLE_CSV], 'sample_products.csv', { type: 'text/csv' })
    importSample.mutate({ key: DATASET_KEY, format: 'csv', overwrite: false, file })
  }

  function dropTourNodes(items: { nodeType: string; label?: string; params?: Record<string, unknown> }[], afterFetch: boolean) {
    const canvas = document.querySelector('.ed-canvas')?.getBoundingClientRect()
    if (!canvas || items.length === 0) return
    const current = latestSpecRef.current ?? spec
    const fetchNode = current?.nodes.find((n) => n.type === 'fetch_internal' && n.params?.key === DATASET_KEY)
    const anchor = afterFetch && fetchNode ? document.querySelector(`.react-flow__node[data-id="${fetchNode.id}"]`)?.getBoundingClientRect() : undefined
    const startX = anchor ? anchor.left + NODE_WIDTH / 2 : canvas.left + Math.min(160, canvas.width * 0.15)
    const baseY = anchor ? anchor.top + NODE_TILE / 2 : canvas.top + canvas.height * 0.4
    const room = canvas.right - 60 - startX
    const spacing = Math.min(170, Math.max(100, room / items.length))
    const firstCol = anchor ? 1 : 0
    let col = firstCol
    let row = 0
    for (const item of items) {
      let x = startX + col * spacing
      if (x > canvas.right - 60) {
        row += 1
        col = firstCol
        x = startX + col * spacing
      }
      window.dispatchEvent(new CustomEvent<PaletteDrop>(NODE_DROP_EVENT, { detail: { ...item, x, y: baseY + row * 120, width: NODE_WIDTH } }))
      col += 1
    }
  }

  function assistTour(step: TourStep) {
    const current = latestSpecRef.current ?? spec
    switch (step.assist) {
      case 'click': {
        const selector = targetsOf(step)[0]
        if (selector) document.querySelector<HTMLElement>(selector)?.click()
        return
      }
      case 'import':
        importTourSample()
        return
      case 'drop-fetch':
        if (current?.nodes.some((n) => n.type === 'fetch_internal' && n.params?.key === DATASET_KEY)) return
        dropTourNodes([{ nodeType: 'fetch_internal', label: DATASET_KEY, params: { key: DATASET_KEY } }], false)
        return
      case 'drop-nodes':
        if (!current) return
        dropTourNodes(
          PIPELINE_TYPES.filter((type) => !current.nodes.some((n) => n.type === type)).map((type) => ({ nodeType: type })),
          true,
        )
        return
      case 'connect': {
        if (!current) return
        for (const [from, to] of missingConnections(current)) actionsRef.current?.connectNodes(from, to)
        const start = current.nodes.find((n) => n.type === 'fetch_internal' && n.params?.key === DATASET_KEY)
        const ordered = [start, ...PIPELINE_TYPES.map((type) => current.nodes.find((n) => n.type === type))]
        if (ordered.every(Boolean)) actionsRef.current?.arrangeChain(ordered.map((n) => n!.id))
        return
      }
      case 'fill-node': {
        const type = step.nodeType
        if (!type) return
        document.querySelector<HTMLElement>(`[data-tour="canvas-node-${type}"]`)?.click()
        fillTourParams([type])
        return
      }
      case 'run':
        void handleRun()
        return
    }
  }

  function openTab(next: string) {
    setTabId(next)
    setPanelOpen(true)
  }

  function openPreview(key: string) {
    setPreviewKey(key)
    openTab('preview')
  }

  function validate(target: GraphSpec) {
    const seq = ++validationSeqRef.current
    return validateSpec.mutateAsync(target).then((result) => {
      if (seq === validationSeqRef.current) setValidation(result)
      return result
    })
  }

  async function handleRun() {
    if (!spec || workspace?.role === 'viewer' || runBlocked || runLockRef.current) return
    if (structuralErrors.length > 0) {
      openTab('errors')
      return
    }
    const unfinished = spec.nodes.find((n) => hasPendingFormula(`${workspaceId}:${n.id}`, n.params.expression))
    if (unfinished) {
      setSelectedNodeId(unfinished.id)
      setInspectorOpen(true)
      setNotice(t(`Chưa chạy: công thức ở “${unfinished.name}” chưa xong`, `Not run: unfinished formula in “${unfinished.name}”`))
      setTimeout(() => setNotice(null), 5000)
      return
    }
    runLockRef.current = true
    try {
      const result = await validate(spec)
      if (!result.valid) {
        openTab('errors')
        return
      }
      const run = await createRun.mutateAsync(spec)
      setActiveRun({ id: run.id, status: run.status, baseline: spec })
      openTab('run')
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) showNotice(error.message)
      return
    } finally {
      runLockRef.current = false
    }
  }

  useHotkeys([
    ...bind(
      'run',
      () => {
        void handleRun()
      },
      true,
    ),
    ...bind('panel', () => setPanelOpen((open) => !open)),
  ])

  function showNotice(message: string) {
    setNotice(message)
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = setTimeout(() => setNotice(null), NOTICE_MS)
  }

  useEffect(() => () => {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
  }, [])

  function integrateRemote(remoteSpec: GraphSpec, remoteVersion: number, remoteWins?: Set<string>) {
    const base = baseRef.current
    const local = latestSpecRef.current
    if (!base || !local) return
    const remote = normalizeSpec(remoteSpec)
    const merged = mergeSpecs(base.spec, local, remote, remoteWins)
    baseRef.current = { spec: remote, version: Math.max(remoteVersion, base.version) }
    if (specsEqual(merged, local)) return
    latestSpecRef.current = merged
    actionsRef.current?.applyRemote(merged, base.spec, remote)
    if (!specsEqual(merged, remote)) setSaveTick((tick) => tick + 1)
  }

  const handleRemoteSpec = useCallback((version: number, remoteSpec: unknown) => {
    const base = baseRef.current
    if (!base || version <= base.version || !remoteSpec) return
    integrateRemote(remoteSpec as GraphSpec, version)
  }, [])

  const handleLockDenied = useCallback((target: LockTarget) => {
    actionsRef.current?.deselectElements([target])
    showNotice(tr('Phần tử này đang được người khác chỉnh sửa', 'That element is being edited by someone else'))
  }, [])

  const collab = useCollab({
    workspaceId,
    enabled: Boolean(workspace),
    onSpecUpdated: handleRemoteSpec,
    onHello: (specVersion) => {
      if (baseRef.current && specVersion > baseRef.current.version) {
        queryClient.invalidateQueries({ queryKey: workspaceQueryKey(workspaceId) })
      }
    },
    onAccessLost: () => queryClient.invalidateQueries({ queryKey: workspaceQueryKey(workspaceId) }),
    onResourcesChanged: (key, action) => {
      if (action === 'deleted' && key) {
        queryClient.removeQueries({ queryKey: [...resourcesQueryKey(workspaceId), key] })
      }
      queryClient.invalidateQueries({ queryKey: resourcesQueryKey(workspaceId) })
      queryClient.invalidateQueries({ queryKey: workspacesQueryKey, exact: true })
    },
    onLockDenied: handleLockDenied,
  })

  async function flushSave() {
    const base = baseRef.current
    const target = latestSpecRef.current
    if (!base || !target || savingRef.current) return
    if (specsEqual(target, base.spec)) return

    savingRef.current = true
    try {
      const saved = await updateWorkspace.mutateAsync({ spec: target, base_version: base.version })
      failuresRef.current = 0
      const current = baseRef.current
      if (current && saved.spec_version > current.version && saved.spec) {
        baseRef.current = { spec: normalizeSpec(saved.spec), version: saved.spec_version }
      }
    } catch (error) {
      failuresRef.current += 1
      const retry = failuresRef.current < MAX_SAVE_FAILURES
      if (error instanceof ApiError && error.code === 'spec_version_conflict' && error.data?.spec) {
        integrateRemote(error.data.spec as GraphSpec, Number(error.data.version))
        if (retry) setSaveTick((tick) => tick + 1)
      } else if (error instanceof ApiError && error.code === 'element_locked') {
        const blocked = (error.data?.elements as LockedElement[] | undefined) ?? []
        try {
          const fresh = await getWorkspace(workspaceId)
          if (fresh.spec) {
            integrateRemote(fresh.spec, fresh.spec_version, new Set(blocked.map((item) => lockKey(item.kind, item.id))))
          }
          showNotice(
            tr(
              'Một số thay đổi đã được hoàn tác vì người khác đang chỉnh sửa các phần tử đó',
              'Some changes were reverted because others are editing those elements',
            ),
          )
          if (retry) setSaveTick((tick) => tick + 1)
        } catch {
          return
        }
      }
    } finally {
      savingRef.current = false
    }
  }

  useEffect(() => {
    if (!workspace) return
    if (hydratedForRef.current !== workspace.id) {
      const initial = normalizeSpec(workspace.spec ?? emptySpec(workspace.name))
      setSpec(initial)
      latestSpecRef.current = initial
      baseRef.current = { spec: initial, version: workspace.spec_version }
      hydratedForRef.current = workspace.id
      validationSeqRef.current += 1
      setValidation(null)
      lastValidatedRef.current = null
      return
    }
    if (baseRef.current && workspace.spec && workspace.spec_version > baseRef.current.version) {
      integrateRemote(workspace.spec, workspace.spec_version)
    }
  }, [workspace])

  const readOnly = workspace?.role === 'viewer'
  const debouncedSpec = useDebounce(spec, 500)
  const { data: graphSchema, isLoading: schemaLoading, isPlaceholderData: schemaStale } = useGraphSchema(workspaceId, debouncedSpec)

  useEffect(() => {
    if (readOnly) return
    if (!debouncedSpec && saveTick === 0) return
    void flushSave()
  }, [debouncedSpec, saveTick, readOnly])

  const resourcesSignature = resourcesLoaded ? resourceKeys.join('\u0000') : null

  useEffect(() => {
    if (!debouncedSpec || resourcesSignature === null) return
    const signature = `${JSON.stringify(debouncedSpec)}#${resourcesSignature}`
    if (signature === lastValidatedRef.current) return
    lastValidatedRef.current = signature
    validate(debouncedSpec).catch(() => {
      if (lastValidatedRef.current === signature) lastValidatedRef.current = null
    })
  }, [debouncedSpec, resourcesSignature])

  const handleSpecChange = useCallback(
    (next: GraphSpec) => {
      if (readOnly) return
      latestSpecRef.current = next
      setSpec(next)
      collab.touch()
    },
    [collab.touch, readOnly],
  )

  const importSpec = useCallback((next: GraphSpec) => actionsRef.current?.replaceSpec(next), [])

  const lockHolders = useMemo(() => {
    const byId = new Map(collab.users.map((user) => [user.id, user]))
    const result: Record<string, LockHolder> = {}
    for (const lock of collab.locks) {
      if (lock.conn_id === collab.connId) continue
      const user = byId.get(lock.user_id)
      result[lockKey(lock.kind, lock.id)] = {
        userId: lock.user_id,
        name: user ? userLabel(user) : t('Ai đó', 'Someone'),
        avatarUrl: user?.avatar_url ?? null,
        color: userColor(lock.user_id),
      }
    }
    return result
  }, [collab.locks, collab.users, collab.connId, t])

  const descriptorFor = useMemo(() => {
    const map = new Map<string, { descriptor: NonNullable<typeof nodeLibrary>['builtin'][number]; category: string }>()
    nodeLibrary?.builtin.forEach((d) => map.set(d.type, { descriptor: d, category: categoryOf(d) }))
    nodeLibrary?.custom.forEach((d) => map.set(d.type, { descriptor: d, category: 'Custom' }))
    return map
  }, [nodeLibrary])

  const structuralErrors = useMemo(() => (spec ? structuralIssues(spec, (type) => descriptorFor.get(type)?.descriptor) : []), [spec, descriptorFor])
  // Shape problems are certain without the engine, and the engine's own wording for them (e.g. a cycle reads as "no entry node") misleads.
  const shownValidation = useMemo<ValidateResponse | null>(() => (structuralErrors.length > 0 ? { valid: false, errors: structuralErrors } : validation), [structuralErrors, validation])
  const runGate =
    structuralErrors.length > 0 || (shownValidation !== null && !shownValidation.valid)
      ? t('Pipeline đang có lỗi, xem tab Lỗi trước khi chạy', 'The pipeline has errors. Fix them in the Errors tab before running')
      : spec && spec.nodes.length === 0
        ? t('Hãy thêm node Source để bắt đầu', 'Add a Source node to start')
        : null
  const errorGroups = useMemo(() => (spec && shownValidation && !shownValidation.valid ? groupErrors(spec, shownValidation.errors) : null), [spec, shownValidation])
  const nodeErrors = useMemo(() => {
    const result: Record<string, string[]> = {}
    if (shownValidation && !shownValidation.valid) {
      for (const error of shownValidation.errors) {
        if (error.node_id) (result[error.node_id] ??= []).push(shortErrorMessage(error.message))
      }
    }
    return result
  }, [shownValidation])
  const blockedIds = useMemo(() => blockedNodes(spec?.connections ?? [], Object.keys(nodeErrors)), [spec?.connections, nodeErrors])

  if (workspaceFailed) {
    const accessLost = workspaceError instanceof ApiError && workspaceError.status === 403
    return (
      <div className="ed-empty">
        <div className="panel rise">
          <h1 className="m-0 mb-2 text-[20px] font-bold tracking-tight">
            {accessLost ? t('Quyền truy cập đã bị thu hồi', 'Access removed') : t('Không tìm thấy Workspace', 'Workspace not found')}
          </h1>
          <p className="m-0 mb-5 text-[13.5px] text-slate">
            {accessLost
              ? t(
                  'Bạn không còn quyền truy cập vào Workspace này. Chủ sở hữu có thể đã gỡ quyền của bạn. Mọi thay đổi chưa kịp lưu đều không được giữ lại.',
                  "You no longer have access to this workspace. The owner may have removed you. Any changes you haven't saved were not kept.",
                )
              : t('Workspace có thể đã bị xóa, hoặc bạn không có quyền truy cập.', "It may have been deleted, or you don't have access to it.")}
          </p>
          <Link to="/app" className="btn btn-primary btn-md">
            {t('Mở Workspace khác', 'Open another workspace')}
          </Link>
        </div>
      </div>
    )
  }

  if (isLoading || libraryPending || !spec) {
    return (
      <div className="h-full grid place-items-center">
        <div className="spinner" />
      </div>
    )
  }

  const selectedNode = selectedNodeId && lockHolders[lockKey('node', selectedNodeId)] ? null : spec.nodes.find((n) => n.id === selectedNodeId) ?? null
  const tourHidesInspector = Boolean(currentTourStep?.hideInspector || (currentTourStep?.nodeType && selectedNode?.type !== currentTourStep.nodeType))
  const selectedMeta = selectedNode ? descriptorFor.get(selectedNode.type) : undefined
  const selectedSchema = selectedNode ? graphSchema?.nodes?.[selectedNode.id] : undefined
  const upstreamBlocked = Boolean(
    selectedNode &&
      !isSourceType(selectedNode.type) &&
      !schemaLoading &&
      (blockedIds.has(selectedNode.id) || !inputsReady(selectedSchema, selectedMeta?.descriptor.in_ports)),
  )
  const inspectorLocked = readOnly || upstreamBlocked
  const validationStatus: ValidationStatus = validateSpec.isPending ? 'checking' : validateSpec.isError && structuralErrors.length === 0 ? 'failed' : shownValidation ? 'ready' : 'idle'

  async function copySpecJson() {
    if (!spec) return
    try {
      await navigator.clipboard.writeText(JSON.stringify(spec, null, 2))
      showNotice(t('Đã sao chép JSON', 'JSON copied'))
    } catch {
      showNotice(t('Không thể sao chép JSON', 'Could not copy JSON'))
    }
  }

  function downloadSpecJson() {
    if (!spec) return
    const blob = new Blob([JSON.stringify(spec, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${(spec.name || 'pipeline').replace(/[\\/:*?"<>|\s]+/g, '_')}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  async function importSpecFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || readOnly || !spec) return
    try {
      importSpec(parseImportedSpec(await file.text(), spec.name))
    } catch (error) {
      showNotice(error instanceof Error ? error.message : t('Không thể nhập file này', 'Could not import this file'))
    }
  }

  const jsonMenuItems: ActionMenuItem[] = [
    {
      label: t('Nhập JSON', 'Import JSON'),
      icon: <UploadIcon className="w-4 h-4" />,
      disabled: readOnly,
      title: readOnly
        ? t('Quyền chỉ xem', 'View-only access')
        : t('Thay thế pipeline bằng file JSON spec (nhấn Ctrl+Z để hoàn tác)', 'Replace the pipeline with a JSON spec (Ctrl+Z to undo)'),
      onSelect: () => importInputRef.current?.click(),
    },
    { label: t('Sao chép JSON', 'Copy JSON'), icon: <CopyIcon className="w-4 h-4" />, onSelect: copySpecJson },
    { label: t('Tải .json', 'Download .json'), icon: <DownloadIcon className="w-4 h-4" />, onSelect: downloadSpecJson },
  ]

  const progressNodes = spec?.nodes.filter((node) => descriptorFor.get(node.type)?.descriptor.optional.progress) ?? []
  const progressModes = new Set(progressNodes.map((node) => String(node.params.progress ?? 'auto')))
  const progressMode = progressModes.size > 1 ? '' : ([...progressModes][0] ?? 'auto')

  function setProgressMode(mode: string) {
    progressNodes.forEach((node) => actionsRef.current?.updateParams(node.id, { ...node.params, progress: mode }))
  }

  const showMetaGroup = readOnly || (!isMobile && (workspace?.role === 'member' || collab.status !== 'connecting' || (auth_enabled && workspace?.role === 'owner')))

  const paneMenuItems: ContextMenuItem[] = [
    ...(readOnly ? [] : [{ label: t('Nhập JSON', 'Import JSON'), icon: <UploadIcon />, onClick: () => importInputRef.current?.click() }]),
    { label: t('Sao chép JSON', 'Copy JSON'), icon: <CopyIcon />, onClick: copySpecJson },
    { label: t('Tải .json', 'Download .json'), icon: <DownloadIcon />, onClick: downloadSpecJson },
  ]

  const tabs: BottomPanelTab[] = [
    {
      id: 'errors',
      label: t('Lỗi', 'Errors'),
      icon: <AlertIcon />,
      badge: errorGroups && errorGroups.problemCount > 0 ? errorGroups.problemCount : undefined,
      content: (
        <ErrorsPanel
          status={validationStatus}
          valid={Boolean(shownValidation?.valid)}
          hasNodes={spec.nodes.length > 0}
          groups={errorGroups}
          categoryFor={(type) => descriptorFor.get(type)?.category ?? 'Transform'}
          onRetry={() => validate(spec).catch(() => undefined)}
          onFocusNode={(id) => {
            setFocusNodeId(id)
            setInspectorOpen(true)
          }}
          onHoverNode={setHoverNodeId}
        />
      ),
    },
    {
      id: 'run',
      label: t('Chạy', 'Run'),
      icon: <PlayOutlineIcon />,
      content: <RunHistoryPanel key={workspaceId} workspaceId={workspaceId} readOnly={readOnly} focusRunId={activeRun?.id ?? null} />,
    },
    {
      id: 'preview',
      label: t('Xem trước', 'Preview'),
      icon: <TableIcon />,
      content: <DatasetPreviewPanel key={`${workspaceId}:${previewKey ?? ''}`} workspaceId={workspaceId} resourceKey={previewKey} onClose={() => setPreviewKey(null)} />,
    },
  ]

  return (
    <div className="ed">
      <TopbarPortal>
        {showMetaGroup && (
          <>
        <div className="tb-group">
          {!isMobile && workspace?.role === 'member' && <Badge tone="team">{t('Được chia sẻ', 'Shared')}</Badge>}
          {readOnly && <Badge tone="personal">{t('Chỉ xem', 'View only')}</Badge>}
          {!isMobile && collab.status !== 'connecting' && <PresenceBar users={collab.users} meId={collab.me?.id} status={collab.status} />}
          {auth_enabled && !isMobile && workspace?.role === 'owner' && (
            <Button type="button" variant="outline" size="sm" onClick={() => setShowShare(true)}>
              <ShareIcon className="w-3.5 h-3.5" />
              {t('Chia sẻ', 'Share')}
            </Button>
          )}
        </div>
        <span className="topbar-sep" aria-hidden="true" />
          </>
        )}
        <div className="tb-group">
          {!readOnly && (
            <>
              <span className={cn('save-state', saving && 'busy')} title={notice ?? undefined}>
                <i />
                <span className={notice ? undefined : 'sv-text'}>{notice ?? (saving ? t('Đang lưu…', 'Saving…') : t('Đã lưu', 'Saved'))}</span>
              </span>
              <Button type="button" size="sm" data-tour="run-btn" onClick={handleRun} loading={createRun.isPending} disabled={runBlocked || runGate !== null} title={runGate ?? undefined}>
                <PlayIcon className="w-3 h-3" />
                {t('Chạy', 'Run')}
              </Button>
            </>
          )}
        </div>
        <span className="topbar-sep" aria-hidden="true" />
        <div className="tb-group tight">
          {!isMobile && (
            <IconButton size="sm" className="help-btn" active={tour.active} tip={t('Hướng dẫn nhanh', 'Product tour')} tipSide="bottom" onClick={tour.start}>
              <CompassIcon className="w-4 h-4" />
            </IconButton>
          )}
          <ActionMenu icon={<SlidersIcon className="w-4 h-4" />} label="Advance" itemsLabel="JSON" items={jsonMenuItems}>
            <div className="menu-progress" role="presentation" onClick={(event) => event.stopPropagation()}>
              <span className="menu-label">{t('Tiến độ', 'Progress')}</span>
              <Segmented
                value={progressMode}
                onChange={setProgressMode}
                disabled={readOnly || progressNodes.length === 0}
                options={[
                  { value: 'auto', label: 'Auto' },
                  { value: 'exact', label: 'Exact' },
                  { value: 'off', label: 'Off' },
                ]}
              />
            </div>
          </ActionMenu>
          <HelpMenu
            items={[
              ...(isMobile ? [{ label: t('Hướng dẫn nhanh', 'Product tour'), icon: <CompassIcon className="w-4 h-4" />, onSelect: tour.start }] : []),
              ...(auth_enabled && isMobile && workspace?.role === 'owner' ? [{ label: t('Chia sẻ', 'Share'), icon: <ShareIcon className="w-4 h-4" />, onSelect: () => setShowShare(true) }] : []),
              ...(isMobile ? [] : [{ label: t('Phím tắt', 'Shortcuts'), icon: <KeyboardIcon className="w-4 h-4" />, onSelect: () => setShowShortcuts(true) }]),
            ]}
          />
        </div>
      </TopbarPortal>

      <div className="ed-main">
        <ToolSidebar
          workspaceId={workspaceId}
          nodeLibrary={nodeLibrary}
          readOnly={readOnly}
          previewKey={previewKey}
          onPreview={openPreview}
          onResourceDeleted={(key) => setPreviewKey((current) => (current === key ? null : current))}
        />
        <Canvas
          spec={spec}
          onSpecChange={handleSpecChange}
          nodeLibrary={nodeLibrary}
          nodeErrors={nodeErrors}
          blockedIds={blockedIds}
          onBlocked={(message) => {
            setNotice(message)
            setTimeout(() => setNotice(null), 4000)
          }}
          focusNodeId={focusNodeId}
          highlightNodeId={hoverNodeId}
          runInfo={overlay.nodes}
          runChip={
            overlay.summary && (
              <RunOverlayChip
                summary={overlay.summary}
                onOpen={() => openTab('run')}
                onClear={overlay.summary.phase === 'queued' || overlay.summary.phase === 'running' ? undefined : () => setDismissedRunId(activeRun?.id ?? null)}
              />
            )
          }
          selectedNodeId={selectedNodeId}
          onSelectedNodeIdChange={(id) => {
            setSelectedNodeId(id)
            if (!id) setInspectorOpen(false)
          }}
          onNodeOpen={() => setInspectorOpen(true)}
          inspectorOpen={inspectorOpen}
          onSelectionTargetsChange={readOnly ? () => {} : collab.syncSelection}
          locks={lockHolders}
          actionsRef={actionsRef}
          readOnly={readOnly}
          onPreviewDataset={openPreview}
          paneMenuItems={paneMenuItems}
        />
        {selectedNode && (inspectorOpen || tour.active) && !tourHidesInspector && (
          <FloatingInspector
            nodeId={selectedNode.id}
            category={selectedMeta?.category}
            title={
              <InspectorTitle
                key={selectedNode.id}
                node={selectedNode}
                category={selectedMeta?.category ?? 'Transform'}
                readOnly={inspectorLocked}
                onRename={(name) => !inspectorLocked && actionsRef.current?.rename(selectedNode.id, name)}
              />
            }
            onClose={() => actionsRef.current?.deselect()}
          >
            <NodeInspector
              key={selectedNode.id}
              workspaceId={workspaceId}
              node={selectedNode}
              descriptor={selectedMeta?.descriptor}
              category={selectedMeta?.category}
              nodeSchema={selectedSchema}
              schemaLoading={schemaLoading}
              schemaStale={schemaStale}
              readOnly={inspectorLocked}
              lockedNotice={upstreamBlocked ? t('Node này chỉ chỉnh sửa được khi bước phía trước hợp lệ.', 'This node can be edited once the previous step is valid.') : undefined}
              nodeErrors={nodeErrors[selectedNode.id]}
              onChange={(params) => !inspectorLocked && actionsRef.current?.updateParams(selectedNode.id, params)}
            />
          </FloatingInspector>
        )}
      </div>

      <input ref={importInputRef} type="file" accept=".json,application/json" hidden onChange={importSpecFile} />
      {showShortcuts && <ShortcutsDialog onClose={() => setShowShortcuts(false)} />}
      {showShare && workspace?.role === 'owner' && <ShareDialog workspace={workspace} onClose={() => setShowShare(false)} />}

      <BottomPanel tabs={tabs} open={panelOpen} onOpenChange={setPanelOpen} activeTabId={tabId} onActiveTabChange={setTabId} />

      {tour.active && TOUR_STEPS[tour.stepIndex] && (
        <TourOverlay
          step={TOUR_STEPS[tour.stepIndex]}
          index={tour.stepIndex}
          ctx={{ resourceKeys, spec, validation, hasRun: activeRun !== null, runStatus, selectedNodeType: selectedNode?.type } satisfies TourContext}
          onGoTo={tour.goTo}
          onStop={stopTour}
          onFinish={finishTour}
          canClean={tourCanClean}
          onAssist={assistTour}
        />
      )}
    </div>
  )
}
