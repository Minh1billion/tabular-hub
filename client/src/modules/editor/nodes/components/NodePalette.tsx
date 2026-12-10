import { useEffect, useMemo, useRef, useState } from 'react'
import { NodeDescriptor, NodeLibrary } from '@/modules/editor/types'
import { useUnregisterNode } from '@/modules/editor/nodes/hooks'
import { isMobileViewport, useIsMobile } from '@/shared/hooks/useIsMobile'
import { useLocale } from '@/shared/hooks/useLocale'
import { NodeTip, useHoverRect } from '@/modules/editor/components/NodeTip'
import { Input } from '@/shared/components/ui/Input'
import { IconButton } from '@/shared/components/ui/IconButton'
import { ConfirmDialog } from '@/shared/components/ui/ConfirmDialog'
import { ChevronIcon, PlusIcon, SearchIcon } from '@/shared/components/ui/icons'
import { cn } from '@/shared/lib/cn'
import { CATEGORY_ORDER, CategoryIcon, NodeCategory, categoryOf } from '../category'
import { RegisterNodeDialog } from './RegisterNodeDialog'
import { usePaletteDrag } from '../lib/usePaletteDrag'
import { NodeIcon } from '../icons'
import { TRANSFORM_GROUPS, categoryLabel, nodeGroup, nodeHint, nodeLabel, nodeSearchText, transformGroupLabel } from '../lib/nodeMeta'

function groupByCategory(descriptors: NodeDescriptor[]) {
  const groups = new Map<NodeCategory, NodeDescriptor[]>()
  for (const descriptor of descriptors) {
    const label = categoryOf(descriptor)
    groups.set(label, [...(groups.get(label) ?? []), descriptor])
  }
  return CATEGORY_ORDER.filter((label) => groups.has(label)).map((label) => [label, groups.get(label)!] as const)
}

interface NodeItemProps {
  descriptor: NodeDescriptor
  category: NodeCategory
  readOnly?: boolean
  onDelete?: () => void
}

function NodeItem({ descriptor, category, readOnly = false, onDelete }: NodeItemProps) {
  const { t } = useLocale()
  const { rect, show, hide } = useHoverRect()
  const label = category === 'Custom' ? descriptor.type : nodeLabel(descriptor.type)
  const hint = category === 'Custom' ? '' : nodeHint(descriptor.type)
  const { drag, ghost, onPointerDown, onClick } = usePaletteDrag({ nodeType: descriptor.type, label, category, onStart: hide })

  return (
    <div
      onPointerDown={readOnly ? undefined : onPointerDown}
      onClick={readOnly ? undefined : onClick}
      onPointerEnter={(event) => !drag && event.pointerType === 'mouse' && !isMobileViewport() && show(event.currentTarget)}
      onPointerLeave={hide}
      className={cn('pal-item', drag && 'dragging')}
      data-cat={category}
      data-tour={`node-${descriptor.type}`}
    >
      <span className="cat-tile nt">
        <NodeIcon type={descriptor.type} category={category} />
      </span>
      <div className="grow">
        <b>{label}</b>
        {hint && <small>{hint}</small>}
      </div>
      {onDelete && (
        <IconButton size="sm" flat tone="danger" className="x" tip={t('Xóa', 'Delete')} aria-label={t(`Xóa node tùy chỉnh ${descriptor.type}`, `Delete custom node ${descriptor.type}`)} onClick={onDelete}>
          <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
            <path d="M6 6 18 18M6 18 18 6" />
          </svg>
        </IconButton>
      )}
      {ghost}
      {rect && !drag && <NodeTip rect={rect} prefer="right" label={label} nodeType={descriptor.type} category={category} descriptor={descriptor} />}
    </div>
  )
}

function matchesQuery(descriptor: NodeDescriptor, category: NodeCategory, query: string) {
  if (descriptor.listed === false) return false
  if (query === '') return true
  if (category === 'Custom') return descriptor.type.toLowerCase().includes(query)
  return nodeSearchText(descriptor.type).includes(query)
}

function sortedByLabel(descriptors: NodeDescriptor[]) {
  return [...descriptors].sort((a, b) => nodeLabel(a.type).localeCompare(nodeLabel(b.type)))
}

function transformSections(descriptors: NodeDescriptor[]) {
  const sections = TRANSFORM_GROUPS.map((name) => [name, sortedByLabel(descriptors.filter((d) => nodeGroup(d.type) === name))] as const)
  const others = sortedByLabel(descriptors.filter((d) => !TRANSFORM_GROUPS.some((name) => name === nodeGroup(d.type))))
  return others.length > 0 ? [...sections, ['Other', others] as const] : sections
}

interface GroupProps {
  category: NodeCategory
  count: number
  open: boolean
  onToggle: () => void
  action?: React.ReactNode
  children: React.ReactNode
}

function Group({ category, count, open, onToggle, action, children }: GroupProps) {
  return (
    <section className="pal-group" data-cat={category}>
      <div className="pal-head">
        <button type="button" className="pal-toggle" aria-expanded={open} onClick={onToggle}>
          <ChevronIcon className={cn('chev', open && 'open')} />
          <span className="cat-tile">
            <CategoryIcon category={category} />
          </span>
          <span>{categoryLabel(category)}</span>
          <em>{count}</em>
        </button>
        {action}
      </div>
      {open && <div className="pal-list">{children}</div>}
    </section>
  )
}

interface NodePaletteProps {
  workspaceId: string
  nodeLibrary?: NodeLibrary
  readOnly?: boolean
}

export function NodePalette({ workspaceId, nodeLibrary, readOnly = false }: NodePaletteProps) {
  const isMobile = useIsMobile()
  const { t } = useLocale()
  const [isRegistering, setIsRegistering] = useState(false)
  const [search, setSearch] = useState('')
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const [deletingNodeName, setDeletingNodeName] = useState<string | null>(null)
  const unregisterNode = useUnregisterNode(workspaceId)
  const searchRef = useRef<HTMLInputElement>(null)

  const query = search.trim().toLowerCase()
  const builtin = useMemo(
    () => nodeLibrary?.builtin.filter((d) => matchesQuery(d, categoryOf(d), query)) ?? [],
    [nodeLibrary, query],
  )
  const custom = useMemo(() => nodeLibrary?.custom.filter((d) => matchesQuery(d, 'Custom', query)) ?? [], [nodeLibrary, query])
  const grouped = useMemo(() => groupByCategory(builtin), [builtin])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== '/' || (event.target as HTMLElement).closest('input, textarea, select')) return
      event.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function toggle(label: string) {
    setClosed((current) => {
      const next = new Set(current)
      if (next.has(label)) next.delete(label)
      else next.add(label)
      return next
    })
  }

  function isOpen(label: string) {
    return query !== '' || !closed.has(label)
  }

  function confirmDelete() {
    if (!deletingNodeName) return
    unregisterNode.mutate(deletingNodeName, { onSuccess: () => setDeletingNodeName(null) })
  }

  const empty = query !== '' && grouped.length === 0 && custom.length === 0

  return (
    <>
      <div className="pal-search">
        <SearchIcon />
        <Input
          ref={searchRef}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return
            setSearch('')
            e.currentTarget.blur()
          }}
          placeholder={t('Tìm kiếm node', 'Search nodes')}
        />
        {search ? (
          <button type="button" className="pal-clear" aria-label={t('Xóa tìm kiếm', 'Clear search')} onClick={() => setSearch('')}>
            ×
          </button>
        ) : (
          <kbd>/</kbd>
        )}
      </div>

      {isMobile && !readOnly && <p className="pal-hint">{t('Chạm vào một node để thêm lên canvas.', 'Tap a node to add it to the canvas.')}</p>}

      <div className="ed-side-scroll">
        {grouped.map(([label, list]) => (
          <Group key={label} category={label} count={list.length} open={isOpen(label)} onToggle={() => toggle(label)}>
            {label === 'Transform'
              ? transformSections(list).map(([section, items]) =>
                  items.length > 0 ? (
                    <div key={section} className="pal-section">
                      <div className="pal-sub">{transformGroupLabel(section)}</div>
                      {items.map((descriptor) => (
                        <NodeItem key={descriptor.type} descriptor={descriptor} category={label} readOnly={readOnly} />
                      ))}
                    </div>
                  ) : null,
                )
              : sortedByLabel(list).map((descriptor) => (
                  <NodeItem key={descriptor.type} descriptor={descriptor} category={label} readOnly={readOnly} />
                ))}
          </Group>
        ))}

        {(query === '' || custom.length > 0) && (
          <Group
            category="Custom"
            count={custom.length}
            open={isOpen('Custom')}
            onToggle={() => toggle('Custom')}
            action={
              !readOnly ? (
                <IconButton size="sm" tip={t('Tạo node tùy chỉnh mới', 'New custom node')} tipSide="left" onClick={() => setIsRegistering(true)}>
                  <PlusIcon className="w-3.5 h-3.5" />
                </IconButton>
              ) : undefined
            }
          >
            {custom.map((descriptor) => (
              <NodeItem
                key={descriptor.type}
                descriptor={descriptor}
                category="Custom"
                readOnly={readOnly}
                onDelete={readOnly ? undefined : () => setDeletingNodeName(descriptor.type)}
              />
            ))}
            {custom.length === 0 && <p className="hint m-0">{t('Chưa có node tùy chỉnh nào.', 'No custom nodes yet.')}</p>}
          </Group>
        )}

        {empty && <p className="hint m-0">{t(`Không tìm thấy node khớp “${search}”.`, `No nodes match “${search}”.`)}</p>}
      </div>

      {isRegistering && <RegisterNodeDialog workspaceId={workspaceId} onClose={() => setIsRegistering(false)} />}

      {deletingNodeName && (
        <ConfirmDialog
          title={t(`Xóa node tùy chỉnh "${deletingNodeName}"?`, `Delete custom node "${deletingNodeName}"?`)}
          description={t(
            `Node tùy chỉnh "${deletingNodeName}" sẽ bị xóa vĩnh viễn khỏi Workspace này. Các node trong pipeline đang dùng nó sẽ không còn hoạt động.`,
            `The custom node "${deletingNodeName}" will be permanently removed from this workspace. Any pipeline nodes using it will no longer function.`,
          )}
          confirmLabel={t('Xóa node', 'Delete node')}
          onConfirm={confirmDelete}
          onCancel={() => setDeletingNodeName(null)}
          isLoading={unregisterNode.isPending}
        />
      )}
    </>
  )
}
