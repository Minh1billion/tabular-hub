import { GraphConnection, GraphSpec } from '../types'

type Translate = (vi: string, en: string) => string

export type HistoryStatus = 'past' | 'current' | 'future'

export interface HistoryVersion {
  index: number
  label: string
  at: number
  status: HistoryStatus
}

function connectionKey(connection: GraphConnection) {
  return `${connection.from}|${connection.on ?? ''}|${connection.to}|${connection.into ?? ''}`
}

function quote(name: string) {
  return `“${name}”`
}

export function describeChange(previous: GraphSpec, next: GraphSpec, t: Translate): string {
  const before = new Map(previous.nodes.map((node) => [node.id, node]))
  const after = new Map(next.nodes.map((node) => [node.id, node]))
  const added = next.nodes.filter((node) => !before.has(node.id))
  const removed = previous.nodes.filter((node) => !after.has(node.id))

  if (added.length > 0 && removed.length > 0) return t('Thay đổi cấu trúc pipeline', 'Restructured pipeline')
  if (added.length === 1) return t(`Thêm node ${quote(added[0].name)}`, `Add node ${quote(added[0].name)}`)
  if (added.length > 1) return t(`Thêm ${added.length} node`, `Add ${added.length} nodes`)
  if (removed.length === 1) return t(`Xóa node ${quote(removed[0].name)}`, `Delete node ${quote(removed[0].name)}`)
  if (removed.length > 1) return t(`Xóa ${removed.length} node`, `Delete ${removed.length} nodes`)

  const nameOf = (id: string) => after.get(id)?.name ?? before.get(id)?.name ?? id
  const previousKeys = new Set(previous.connections.map(connectionKey))
  const nextKeys = new Set(next.connections.map(connectionKey))
  const linked = next.connections.filter((connection) => !previousKeys.has(connectionKey(connection)))
  const unlinked = previous.connections.filter((connection) => !nextKeys.has(connectionKey(connection)))

  if (linked.length > 0 && unlinked.length > 0) return t('Đổi kết nối', 'Rewire connections')
  if (linked.length === 1) return t(`Nối ${quote(nameOf(linked[0].from))} → ${quote(nameOf(linked[0].to))}`, `Connect ${quote(nameOf(linked[0].from))} → ${quote(nameOf(linked[0].to))}`)
  if (linked.length > 1) return t(`Thêm ${linked.length} kết nối`, `Add ${linked.length} connections`)
  if (unlinked.length === 1) return t(`Gỡ kết nối ${quote(nameOf(unlinked[0].from))} → ${quote(nameOf(unlinked[0].to))}`, `Remove connection ${quote(nameOf(unlinked[0].from))} → ${quote(nameOf(unlinked[0].to))}`)
  if (unlinked.length > 1) return t(`Gỡ ${unlinked.length} kết nối`, `Remove ${unlinked.length} connections`)

  const renamed = next.nodes.filter((node) => before.get(node.id)?.name !== node.name)
  if (renamed.length === 1) {
    const old = before.get(renamed[0].id)?.name ?? ''
    return t(`Đổi tên ${quote(old)} → ${quote(renamed[0].name)}`, `Rename ${quote(old)} → ${quote(renamed[0].name)}`)
  }
  if (renamed.length > 1) return t(`Đổi tên ${renamed.length} node`, `Rename ${renamed.length} nodes`)

  const edited = next.nodes.filter((node) => JSON.stringify(before.get(node.id)?.params) !== JSON.stringify(node.params))
  if (edited.length === 1) return t(`Sửa tham số ${quote(edited[0].name)}`, `Edit ${quote(edited[0].name)}`)
  if (edited.length > 1) return t(`Sửa tham số ${edited.length} node`, `Edit ${edited.length} nodes`)

  const moved = next.nodes.filter((node) => {
    const old = before.get(node.id)
    return old && (old.position.x !== node.position.x || old.position.y !== node.position.y)
  })
  if (moved.length === 1) return t(`Di chuyển ${quote(moved[0].name)}`, `Move ${quote(moved[0].name)}`)
  if (moved.length > 1) return t(`Di chuyển ${moved.length} node`, `Move ${moved.length} nodes`)

  return t('Thay đổi', 'Change')
}
