import { useState } from 'react'
import { PencilIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { GraphNode } from '../types'
import { NodeIcon } from '../nodes/icons'
import { nodeLabel } from '../nodes/lib/nodeMeta'

function focusOnMount(el: HTMLInputElement | null) {
  el?.focus()
}

interface InspectorTitleProps {
  node: GraphNode
  category: string
  readOnly: boolean
  onRename: (name: string) => void
}

export function InspectorTitle({ node, category, readOnly, onRename }: InspectorTitleProps) {
  const { t } = useLocale()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(node.name)
  const kind = nodeLabel(node.type)

  function submit() {
    const trimmed = draft.trim()
    setEditing(false)
    if (trimmed && trimmed !== node.name) onRename(trimmed)
    else setDraft(node.name)
  }

  function startEditing() {
    if (readOnly) return
    setDraft(node.name)
    setEditing(true)
  }

  return (
    <>
      <span className="cat-tile nt fi-tile">
        <NodeIcon type={node.type} category={category} />
      </span>
      <div className="fi-id">
        {editing ? (
          <input
            ref={focusOnMount}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={submit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit()
              if (e.key === 'Escape') {
                setDraft(node.name)
                setEditing(false)
              }
            }}
            className="insp-name-input"
          />
        ) : (
          <span className="fi-namebar">
            <strong
              className="fi-name"
              title={readOnly ? node.name : t(`${node.name} - nhấp đúp để đổi tên`, `${node.name} - double-click to rename`)}
              onDoubleClick={startEditing}
            >
              {node.name}
            </strong>
            {!readOnly && (
              <button type="button" className="fi-edit" aria-label={t('Đổi tên', 'Rename')} onClick={startEditing}>
                <PencilIcon />
              </button>
            )}
          </span>
        )}
        <small className="fi-kind">{kind}</small>
      </div>
    </>
  )
}
