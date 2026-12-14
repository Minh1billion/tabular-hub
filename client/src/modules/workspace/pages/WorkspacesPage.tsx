import { KeyboardEvent, MouseEvent, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Avatar } from '@/shared/components/ui/Avatar'
import { Badge } from '@/shared/components/ui/Badge'
import { Button } from '@/shared/components/ui/Button'
import { ConfirmDialog } from '@/shared/components/ui/ConfirmDialog'
import { ContextMenu } from '@/shared/components/ui/ContextMenu'
import { GridPattern } from '@/shared/components/ui/GridPattern'
import { IconButton } from '@/shared/components/ui/IconButton'
import { PageHead } from '@/shared/components/ui/PageHead'
import { Segmented } from '@/shared/components/ui/Segmented'
import {
  ArrowRightIcon,
  CloseIcon,
  MoreIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  ShareIcon,
  TableIcon,
  TrashIcon,
} from '@/shared/components/ui/icons'
import { RunBadge } from '@/modules/runs/components/RunBadge'
import { useDeleteWorkspace, useWorkspaces } from '../hooks'
import {
  WorkspaceSort,
  formatAbsolute,
  formatRelative,
  lastActivityAt,
  plural,
  sortWorkspaces,
  touchWorkspace,
} from '../lib/activity'
import { WorkspaceListItem } from '../types'
import { ShareDialog } from '../components/ShareDialog'
import { useFeatures } from '@/modules/features/hooks'
import { useLocale } from '@/shared/hooks/useLocale'
import { WorkspaceDialog } from '../components/WorkspaceDialog'

type ScopeFilter = 'all' | 'owned' | 'shared'

interface MenuState {
  workspace: WorkspaceListItem
  x: number
  y: number
}

export function WorkspacesPage() {
  const navigate = useNavigate()
  const { t } = useLocale()
  const { data: workspaces, isLoading, isError, error, refetch } = useWorkspaces()
  const deleteWorkspace = useDeleteWorkspace()

  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<ScopeFilter>('all')
  const [sort, setSort] = useState<WorkspaceSort>('recent')

  const [creating, setCreating] = useState(false)
  const [renaming, setRenaming] = useState<WorkspaceListItem | null>(null)
  const [sharing, setSharing] = useState<WorkspaceListItem | null>(null)
  const { auth_enabled } = useFeatures()
  const [deleting, setDeleting] = useState<WorkspaceListItem | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)

  const hasShared = useMemo(() => (workspaces ?? []).some((w) => w.role !== 'owner'), [workspaces])

  const filtered = useMemo(() => {
    const list = workspaces ?? []
    const needle = query.trim().toLowerCase()
    const scoped = list.filter((w) => {
      if (scope === 'owned' && w.role !== 'owner') return false
      if (scope === 'shared' && w.role === 'owner') return false
      if (!needle) return true
      const ownerText = w.owner ? `${w.owner.display_name ?? ''} ${w.owner.email}`.toLowerCase() : ''
      return w.name.toLowerCase().includes(needle) || ownerText.includes(needle)
    })
    return sortWorkspaces(scoped, sort)
  }, [workspaces, query, scope, sort])

  function openWorkspace(workspaceId: string) {
    touchWorkspace(workspaceId)
    navigate(`/app/${workspaceId}`)
  }

  function handleCardKeyDown(event: KeyboardEvent<HTMLElement>, workspaceId: string) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      openWorkspace(workspaceId)
    }
  }

  function openCardMenu(event: MouseEvent<HTMLButtonElement>, workspace: WorkspaceListItem) {
    event.stopPropagation()
    if (menu?.workspace.id === workspace.id) {
      setMenu(null)
      return
    }
    const rect = event.currentTarget.getBoundingClientRect()
    const menuWidth = 180
    const x = Math.max(12, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 12))
    const y = Math.min(rect.bottom + 6, window.innerHeight - 160)
    setMenu({ workspace, x, y })
  }

  function handleDeleteConfirm() {
    if (!deleting) return
    setDeleteError(null)
    deleteWorkspace.mutate(deleting.id, {
      onSuccess: () => setDeleting(null),
      onError: (e) => setDeleteError(e instanceof Error ? e.message : t('Đã xảy ra lỗi. Vui lòng thử lại.', 'Something went wrong. Please try again.')),
    })
  }

  const headTitle = t('Workspaces của bạn', 'Your workspaces')
  const headSubtitle = t('Chọn một Workspace để mở trình thiết kế pipeline, hoặc tạo Workspace mới.', 'Choose a workspace to open the pipeline editor, or create a new one.')

  if (isLoading) {
    return (
      <div className="pg">
        <GridPattern cellSize={28} className="pg-grid" />
        <div className="pg-body ws-skel">
          <PageHead
            kicker="Workspaces"
            title={headTitle}
            subtitle={headSubtitle}
          />
          <div className="ws-grid">
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <div key={index} className="skeleton" style={{ height: 168 }} />
            ))}
          </div>
        </div>
      </div>
    )
  }

  if (isError) {
    return (
      <div className="pg">
        <GridPattern cellSize={28} className="pg-grid" />
        <div className="pg-body">
          <PageHead
            kicker="Workspaces"
            title={headTitle}
            subtitle={headSubtitle}
          />
          <div className="ws-empty panel">
            <h2 className="m-0 mb-2 text-[18px] font-bold">{t('Không thể tải danh sách Workspaces', "Couldn't load workspaces")}</h2>
            <p className="m-0 mb-4 text-[13.5px] text-slate">{error instanceof Error ? error.message : t('Đã xảy ra lỗi.', 'Something went wrong.')}</p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              {t('Thử lại', 'Try again')}
            </Button>
          </div>
        </div>
      </div>
    )
  }

  const allCount = workspaces?.length ?? 0

  return (
    <div className="pg">
      <GridPattern cellSize={28} className="pg-grid" />

      <div className="pg-body">
        <PageHead
          kicker="Workspaces"
          title={headTitle}
          subtitle={headSubtitle}
          actions={
            <Button size="sm" onClick={() => setCreating(true)}>
              <PlusIcon className="w-4 h-4" />
              {t('Tạo Workspace', 'Create workspace')}
            </Button>
          }
        />

        {allCount === 0 ? (
          <div className="ws-empty panel rise">
            <span className="cat-tile" data-cat="Transform">
              <PlusIcon className="w-5 h-5" />
            </span>
            <h2>{t('Tạo Workspace đầu tiên của bạn', 'Create your first workspace')}</h2>
            <p>{t('Mỗi Workspace lưu trữ một pipeline cùng các dataset, node tùy chỉnh và lịch sử chạy.', 'A workspace holds one pipeline, its datasets, custom nodes, and run history.')}</p>
            <Button onClick={() => setCreating(true)}>
              <PlusIcon className="w-4 h-4" />
              {t('Tạo Workspace', 'Create workspace')}
            </Button>
          </div>
        ) : (
          <>
            <div className="ws-toolbar">
              <div className="ws-search">
                <SearchIcon className="ws-search-ico" />
                <input
                  type="text"
                  className="input"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('Tìm kiếm Workspace…', 'Search workspaces…')}
                  aria-label={t('Tìm kiếm Workspace', 'Search workspaces')}
                />
                {query && (
                  <button
                    type="button"
                    className="ws-search-clear"
                    onClick={() => setQuery('')}
                    aria-label={t('Xóa tìm kiếm', 'Clear search')}
                  >
                    <CloseIcon className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="ws-controls">
                {hasShared && (
                  <Segmented
                    value={scope}
                    onChange={setScope}
                    options={[
                      { value: 'all', label: t('Tất cả', 'All') },
                      { value: 'owned', label: t('Của tôi', 'Owned') },
                      { value: 'shared', label: t('Được chia sẻ', 'Shared') },
                    ]}
                  />
                )}
                <Segmented
                  value={sort}
                  onChange={setSort}
                  options={[
                    { value: 'recent', label: t('Gần đây', 'Recent') },
                    { value: 'name', label: t('Theo tên', 'Name') },
                  ]}
                />
              </div>
            </div>

            {filtered.length === 0 ? (
              <div className="empty-state rise">
                <h3>{t('Không tìm thấy Workspace phù hợp', 'No matching workspaces')}</h3>
                <p className="m-0 mb-4 text-[13.5px]">{t('Hãy thử thay đổi từ khóa tìm kiếm hoặc bộ lọc.', 'Try adjusting your search or filter.')}</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setQuery('')
                    setScope('all')
                  }}
                >
                  {t('Xóa bộ lọc', 'Clear filters')}
                </Button>
              </div>
            ) : (
              <div className="ws-grid stagger">
                {filtered.map((workspace) => {
                  const activity = lastActivityAt(workspace)
                  const ownerLabel = workspace.owner ? workspace.owner.display_name || workspace.owner.email : null

                  return (
                    <article
                      key={workspace.id}
                      className="ws-card"
                      role="button"
                      tabIndex={0}
                      onClick={() => openWorkspace(workspace.id)}
                      onKeyDown={(e) => handleCardKeyDown(e, workspace.id)}
                    >
                      <div className="ws-card-top">
                        <Avatar name={ownerLabel ?? workspace.name} imageUrl={workspace.owner?.avatar_url} size={36} className="ws-card-avatar" />
                        <div className="ws-card-title">
                          <h3 title={workspace.name}>{workspace.name}</h3>
                          {workspace.role !== 'owner' ? (
                            <div className="ws-card-sub">
                              <Badge tone={workspace.role === 'viewer' ? 'personal' : 'team'}>
                                {workspace.role === 'viewer' ? t('Chỉ xem', 'View only') : t('Được chia sẻ', 'Shared')}
                              </Badge>
                              {ownerLabel && <span className="truncate">{t(`bởi ${ownerLabel}`, `by ${ownerLabel}`)}</span>}
                            </div>
                          ) : (
                            <span className="ws-card-sub">{t('Chủ sở hữu', 'Owner')}</span>
                          )}
                        </div>
                        <IconButton
                          size="sm"
                          flat
                          aria-label={t(`Thao tác cho ${workspace.name}`, `Actions for ${workspace.name}`)}
                          aria-expanded={menu?.workspace.id === workspace.id}
                          data-card-menu-trigger=""
                          onClick={(e) => openCardMenu(e, workspace)}
                        >
                          <MoreIcon className="w-4 h-4" />
                        </IconButton>
                      </div>

                      <div className="ws-card-stats">
                        <span>
                          <TableIcon className="w-3.5 h-3.5" />
                          {plural(workspace.dataset_count, 'dataset')}
                        </span>
                      </div>

                      <div className="ws-card-foot">
                        <div className="ws-card-status">
                          {workspace.last_run ? (
                            <RunBadge status={workspace.last_run.status} />
                          ) : (
                            <span className="ws-card-muted">{t('Chưa chạy lần nào', 'No runs yet')}</span>
                          )}
                        </div>
                        <div className="ws-card-meta">
                          <time dateTime={new Date(activity).toISOString()} title={formatAbsolute(activity)}>
                            {formatRelative(activity)}
                          </time>
                          <ArrowRightIcon className="ws-card-go" />
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          ignoreOutside={(target) => target instanceof Element && Boolean(target.closest('[data-card-menu-trigger]'))}
          items={[
            { label: t('Mở trong trình sửa', 'Open in editor'), icon: <ArrowRightIcon />, onClick: () => openWorkspace(menu.workspace.id) },
            ...(menu.workspace.role === 'owner'
              ? [
                  { label: t('Đổi tên', 'Rename'), icon: <PencilIcon />, onClick: () => setRenaming(menu.workspace) },
                  ...(auth_enabled ? [{ label: t('Chia sẻ', 'Share'), icon: <ShareIcon />, onClick: () => setSharing(menu.workspace) }] : []),
                  {
                    label: t('Xóa', 'Delete'),
                    icon: <TrashIcon />,
                    destructive: true,
                    onClick: () => {
                      setDeleteError(null)
                      setDeleting(menu.workspace)
                    },
                  },
                ]
              : []),
          ]}
        />
      )}

      {creating && (
        <WorkspaceDialog
          mode="create"
          onClose={() => setCreating(false)}
          onDone={(id) => openWorkspace(id)}
        />
      )}

      {renaming && (
        <WorkspaceDialog
          mode="rename"
          workspace={renaming}
          onClose={() => setRenaming(null)}
        />
      )}

      {sharing && <ShareDialog workspace={sharing} onClose={() => setSharing(null)} />}

      {deleting && (
        <ConfirmDialog
          title={t(`Xóa "${deleting.name}"?`, `Delete "${deleting.name}"?`)}
          description={t(
            `Thao tác này sẽ xóa vĩnh viễn "${deleting.name}" cùng toàn bộ pipeline, dataset và lịch sử chạy. Không thể hoàn tác.`,
            `This will permanently delete "${deleting.name}" along with its pipelines, datasets, and run history. This action cannot be undone.`,
          )}
          confirmLabel={t('Xóa Workspace', 'Delete workspace')}
          isLoading={deleteWorkspace.isPending}
          error={deleteError}
          onConfirm={handleDeleteConfirm}
          onCancel={() => {
            setDeleting(null)
            setDeleteError(null)
          }}
        />
      )}
    </div>
  )
}
