import { ComponentType, SVGProps, useEffect, useState } from 'react'
import { cn } from '@/shared/lib/cn'
import { NodeLibrary } from '@/modules/editor/types'
import { useHotkeys } from '@/shared/hooks/useHotkeys'
import { isMobileViewport } from '@/shared/hooks/useIsMobile'
import { useLocale } from '@/shared/hooks/useLocale'
import { NODE_ADDED_EVENT } from '@/modules/editor/nodes/lib/usePaletteDrag'
import { bind } from '../shortcuts'
import { EdgeToggle } from '@/shared/components/ui/EdgeToggle'
import { NodesIcon, TableIcon } from '@/shared/components/ui/icons'
import { NodePalette } from '@/modules/editor/nodes/components/NodePalette'
import { ResourceSidebarList } from '@/modules/resources/components/ResourceSidebarList'
import { useResources } from '@/modules/resources/hooks'
import { ResourceInspector } from '@/modules/resources/components/ResourceInspector'

type ToolTab = 'nodes' | 'resources'

interface ToolSidebarProps {
  workspaceId: string
  nodeLibrary?: NodeLibrary
  readOnly?: boolean
}

export function ToolSidebar({ workspaceId, nodeLibrary, readOnly = false }: ToolSidebarProps) {
  const { t } = useLocale()
  const tabs: { id: ToolTab; label: string; Icon: ComponentType<SVGProps<SVGSVGElement>> }[] = [
    { id: 'nodes', label: 'Nodes', Icon: NodesIcon },
    { id: 'resources', label: t('Tài nguyên', 'Resources'), Icon: TableIcon },
  ]
  const [isOpen, setIsOpen] = useState(() => !isMobileViewport())
  const [activeTab, setActiveTab] = useState<ToolTab>(() => (localStorage.getItem('toolSidebar.tab') as ToolTab | null) ?? 'nodes')
  const [activeResourceKey, setActiveResourceKey] = useState<string | null>(() =>
    localStorage.getItem(`toolSidebar.activeResourceKey:${workspaceId}`),
  )

  useEffect(() => localStorage.setItem('toolSidebar.tab', activeTab), [activeTab])
  useEffect(() => {
    if (activeResourceKey) localStorage.setItem(`toolSidebar.activeResourceKey:${workspaceId}`, activeResourceKey)
    else localStorage.removeItem(`toolSidebar.activeResourceKey:${workspaceId}`)
  }, [workspaceId, activeResourceKey])

  const { data: resourceList, isSuccess: resourcesLoaded } = useResources(workspaceId)

  useEffect(() => {
    if (!resourcesLoaded || !activeResourceKey) return
    if (!resourceList.keys.includes(activeResourceKey)) setActiveResourceKey(null)
  }, [resourcesLoaded, resourceList, activeResourceKey])

  useHotkeys(bind('sidebar', () => setIsOpen((open) => !open)))

  useEffect(() => {
    const close = () => {
      if (isMobileViewport()) setIsOpen(false)
    }
    window.addEventListener(NODE_ADDED_EVENT, close)
    return () => window.removeEventListener(NODE_ADDED_EVENT, close)
  }, [])

  useEffect(() => {
    if (!isOpen) return
    const closeOnCanvasTap = (event: PointerEvent) => {
      if (isMobileViewport() && (event.target as HTMLElement).closest('.ed-canvas')) setIsOpen(false)
    }
    document.addEventListener('pointerdown', closeOnCanvasTap)
    return () => document.removeEventListener('pointerdown', closeOnCanvasTap)
  }, [isOpen])

  function selectResource(key: string | null) {
    setActiveResourceKey(key)
    if (key && isMobileViewport()) setIsOpen(false)
  }

  function selectTab(tab: ToolTab) {
    if (isOpen && activeTab === tab) {
      setIsOpen(false)
      return
    }
    setActiveTab(tab)
    setIsOpen(true)
  }

  const current = tabs.find((tab) => tab.id === activeTab) ?? tabs[0]

  return (
    <>
      <aside className={cn('ed-tools', !isOpen && 'closed')}>
        <EdgeToggle collapsed={!isOpen} onClick={() => setIsOpen((open) => !open)} label={isOpen ? t('Thu gọn bảng', 'Collapse panel') : t('Mở rộng bảng', 'Expand panel')} />
        <nav className="tool-rail" aria-label={t('Công cụ thiết kế', 'Editor tools')}>
          {tabs.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className={cn('tool-rail-btn tip-host', isOpen && activeTab === id && 'on')}
              data-tour={`rail-${id}`}
              data-tip={label}
              data-side="right"
              aria-label={label}
              aria-pressed={isOpen && activeTab === id}
              onClick={() => selectTab(id)}
            >
              <Icon />
            </button>
          ))}
        </nav>

        <div className="tool-panel" data-tour="tool-panel" aria-hidden={!isOpen}>
          <div className="tool-panel-inner">
            <header className="tool-panel-head">
              <current.Icon />
              <h3>{current.label}</h3>
            </header>
            <div className="tool-panel-body">
              {activeTab === 'nodes' && <NodePalette workspaceId={workspaceId} nodeLibrary={nodeLibrary} readOnly={readOnly} />}
              {activeTab === 'resources' && (
                <ResourceSidebarList
                  workspaceId={workspaceId}
                  activeKey={activeResourceKey}
                  readOnly={readOnly}
                  onSelect={selectResource}
                  onDeleted={(key) => {
                    if (key === activeResourceKey) setActiveResourceKey(null)
                  }}
                />
              )}
            </div>
          </div>
        </div>
      </aside>

      {activeResourceKey && (
        <ResourceInspector
          key={activeResourceKey}
          workspaceId={workspaceId}
          resourceKey={activeResourceKey}
          onClose={() => setActiveResourceKey(null)}
        />
      )}
    </>
  )
}
