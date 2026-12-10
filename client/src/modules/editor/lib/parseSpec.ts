import { tr } from '@/shared/lib/i18n'
import { GraphConnection, GraphNode, GraphSpec } from '../types'

const COLUMN_WIDTH = 260
const ROW_HEIGHT = 120

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readNode(raw: unknown, index: number, seen: Set<string>): GraphNode {
  if (!isRecord(raw)) throw new Error(tr(`Node thứ ${index + 1} không phải là một đối tượng`, `Node ${index + 1} is not an object`))
  const { id, type, name, params, position } = raw
  if (typeof id !== 'string' || !id) throw new Error(tr(`Node thứ ${index + 1} cần có id dạng chuỗi`, `Node ${index + 1} needs a string id`))
  if (typeof type !== 'string' || !type) throw new Error(tr(`Node '${id}' cần có thuộc tính type`, `Node '${id}' needs a type`))
  if (seen.has(id)) throw new Error(tr(`Trùng id của node '${id}'`, `Duplicate node id '${id}'`))
  seen.add(id)
  if (params !== undefined && !isRecord(params)) throw new Error(tr(`Tham số params của node '${id}' phải là một đối tượng`, `Node '${id}' params must be an object`))

  const hasPosition = isRecord(position) && typeof position.x === 'number' && typeof position.y === 'number'
  return {
    id,
    type,
    name: typeof name === 'string' && name ? name : type,
    params: (params as Record<string, unknown> | undefined) ?? {},
    position: hasPosition ? { x: position.x as number, y: position.y as number } : { x: index * COLUMN_WIDTH, y: ROW_HEIGHT },
  }
}

function readConnection(raw: unknown, index: number, ids: Set<string>, keys: Set<string>): GraphConnection {
  if (!isRecord(raw)) throw new Error(tr(`Kết nối thứ ${index + 1} không phải là một đối tượng`, `Connection ${index + 1} is not an object`))
  const { from, to, on, into } = raw
  if (typeof from !== 'string' || typeof to !== 'string' || !from || !to) {
    throw new Error(tr(`Kết nối thứ ${index + 1} cần có 'from' và 'to'`, `Connection ${index + 1} needs 'from' and 'to'`))
  }
  if (!ids.has(from) || !ids.has(to)) throw new Error(tr(`Kết nối ${from} → ${to} trỏ tới một node không tồn tại`, `Connection ${from} → ${to} points to a missing node`))
  const key = [from, to, on, into].filter(Boolean).join(':')
  if (keys.has(key)) throw new Error(tr(`Trùng kết nối ${from} → ${to}`, `Duplicate connection ${from} → ${to}`))
  keys.add(key)
  return {
    from,
    to,
    ...(typeof on === 'string' && on ? { on } : {}),
    ...(typeof into === 'string' && into ? { into } : {}),
  }
}

export function parseImportedSpec(text: string, name: string): GraphSpec {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error(tr('File không phải định dạng JSON hợp lệ', 'File is not valid JSON'))
  }
  if (!isRecord(raw)) throw new Error(tr('Spec phải là một đối tượng JSON', 'Spec must be a JSON object'))
  if (!Array.isArray(raw.nodes)) throw new Error(tr("Spec cần có mảng 'nodes'", "Spec needs a 'nodes' array"))
  if (raw.connections !== undefined && !Array.isArray(raw.connections)) throw new Error(tr("'connections' phải là một mảng", "'connections' must be an array"))

  const seen = new Set<string>()
  const nodes = raw.nodes.map((node, index) => readNode(node, index, seen))
  const keys = new Set<string>()
  const connections = ((raw.connections as unknown[] | undefined) ?? []).map((connection, index) =>
    readConnection(connection, index, seen, keys),
  )
  return { name, nodes, connections }
}
