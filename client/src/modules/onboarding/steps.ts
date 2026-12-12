import { GraphSpec } from '@/modules/editor/types'
import { ValidateResponse } from '@/modules/runs/types'
import { getLocale, tr } from '@/shared/lib/i18n'
import { TOUR_EXPORT_DONE_EVENT } from './events'
import { nodeLabel } from '../editor/nodes/lib/nodeMeta'

export const DATASET_KEY = 'sample_products'
export const RESULT_KEY = 'category_summary'

export const PIPELINE_TYPES = ['filter', 'derive', 'group_by', 'sort', 'push_internal'] as const
export type PipelineType = (typeof PIPELINE_TYPES)[number]

export const PIPELINE_PARAMS: Record<(typeof PIPELINE_TYPES)[number], Record<string, unknown>> = {
  filter: { expression: 'df.rating >= 4.5' },
  derive: { column: 'inventory_value', expression: 'df.price * df.stock' },
  group_by: { by: ['category'], aggregations: { inventory_value: 'sum', rating: 'mean' } },
  sort: { by: ['inventory_value'], descending: true },
  push_internal: { key: RESULT_KEY },
}

export const SAMPLE_CSV = `id,product_name,category,price,stock,rating
1,MacBook Air,Electronics,1099.99,15,4.8
2,Wireless Mouse,Electronics,29.99,120,4.5
3,Mechanical Keyboard,Electronics,89.50,45,4.7
4,USB-C Hub,Electronics,34.99,80,4.2
5,Coffee Beans 1kg,Groceries,22.00,200,4.9
6,Green Tea Box,Groceries,12.50,150,4.6
7,Desk Lamp LED,Furniture,42.00,35,4.4
8,Ergonomic Chair,Furniture,250.00,12,4.7
9,Water Bottle 1L,Sports,18.50,90,4.3
10,Yoga Mat,Sports,25.00,60,4.5
11,Noise Cancelling Headphones,Electronics,199.99,28,4.8
12,Standing Desk,Furniture,399.00,8,4.6
`

export interface TourContext {
  resourceKeys: string[]
  spec: GraphSpec
  validation: ValidateResponse | null
  hasRun: boolean
  runStatus?: string
  selectedNodeType?: string
}

export interface TourRow {
  label: string
  value: string
}

export type TourLayout = 'checklist' | 'chain'

export interface GuideFocus {
  index: number
  focus?: string
  option?: string
  warn?: string
}

export type TourLock = 'remove' | 'undo' | 'redo' | 'paste' | 'duplicate' | 'run' | 'resource-delete' | 'menu-delete'

export const TOUR_LOCKS: TourLock[] = ['remove', 'undo', 'redo', 'paste', 'duplicate', 'run', 'resource-delete', 'menu-delete']

export interface TourStep {
  id: string
  title: string
  viTitle: string
  body: string
  viBody: string
  rows?: TourRow[]
  viRows?: TourRow[]
  guide?: string[]
  viGuide?: string[]
  tip?: string
  viTip?: string
  guideFocus?: (params: Record<string, unknown>) => GuideFocus
  layout?: TourLayout
  inModal?: { body: string; rows?: TourRow[] }
  viInModal?: { body: string; rows?: TourRow[] }
  target?: string | string[]
  ensureSidebar?: 'nodes' | 'resources'
  ensureDock?: 'errors' | 'run'
  action?: 'download-sample'
  hint?: 'click' | 'drag' | 'connect'
  assist?: 'click' | 'import' | 'drop-fetch' | 'drop-nodes' | 'connect' | 'fill-node' | 'run'
  bookend?: boolean
  outcome?: string
  viOutcome?: string
  autoMs?: number
  focusAfter?: string
  nodeType?: PipelineType
  advanceOnClick?: boolean
  closeInspectors?: boolean
  hideInspector?: boolean
  doneEvent?: string
  isDone?: (ctx: TourContext) => boolean
  allow?: TourLock[]
}

export function locksOf(step: TourStep): TourLock[] {
  return TOUR_LOCKS.filter((lock) => !step.allow?.includes(lock))
}

export function targetsOf(step: TourStep): string[] {
  if (!step.target) return []
  return Array.isArray(step.target) ? step.target : [step.target]
}

export interface StepView {
  title: string
  body: string
  rows?: TourRow[]
  guide?: string[]
  tip?: string
  layout?: TourLayout
  targets: string[]
  from?: string
  hideHint?: boolean
  focus?: string
  focusOption?: string
  guideIndex?: number
  guideWarn?: string
}

export function nextNodeType(spec: GraphSpec) {
  return PIPELINE_TYPES.find((type) => !spec.nodes.some((node) => node.type === type))
}

export function missingConnections(spec: GraphSpec): [string, string][] {
  const start = spec.nodes.find((node) => node.type === 'fetch_internal' && node.params?.key === DATASET_KEY)
  if (!start) return []
  const ordered = [start, ...PIPELINE_TYPES.map((type) => spec.nodes.find((node) => node.type === type))]
  const missing: [string, string][] = []
  for (let i = 0; i < ordered.length - 1; i++) {
    const a = ordered[i]
    const b = ordered[i + 1]
    if (!a || !b) break
    if (!spec.connections.some((c) => c.from === a.id && c.to === b.id)) missing.push([a.id, b.id])
  }
  return missing
}

export interface ChecklistItem {
  type: PipelineType
  label: string
  placed: boolean
  current: boolean
}

export function nodeChecklist(spec: GraphSpec): ChecklistItem[] {
  const next = nextNodeType(spec)
  return PIPELINE_TYPES.map((type) => ({
    type,
    label: nodeLabel(type),
    placed: spec.nodes.some((node) => node.type === type),
    current: type === next,
  }))
}

export interface ChainItem {
  label: string
  linked: boolean
}

export function chainItems(spec: GraphSpec): ChainItem[] {
  const types = ['fetch_internal', ...PIPELINE_TYPES]
  const start = spec.nodes.find((node) => node.type === 'fetch_internal' && node.params?.key === DATASET_KEY)
  const ordered = [start, ...PIPELINE_TYPES.map((type) => spec.nodes.find((node) => node.type === type))]
  return ordered.map((node, i) => {
    const next = ordered[i + 1]
    return {
      label: nodeLabel(types[i]),
      linked: Boolean(node && next && spec.connections.some((c) => c.from === node.id && c.to === next.id)),
    }
  })
}

export function guideOf(step: TourStep, ctx: TourContext): GuideFocus | undefined {
  if (!step.guideFocus || !step.nodeType) return undefined
  const node = ctx.spec.nodes.find((item) => item.type === step.nodeType)
  return step.guideFocus(node?.params ?? {})
}

export function stepOutcome(step: TourStep): string | undefined {
  return getLocale() === 'vi' ? (step.viOutcome ?? step.outcome) : step.outcome
}

export function stepModalView(step: TourStep): { body: string; rows?: TourRow[] } | undefined {
  return getLocale() === 'vi' ? (step.viInModal ?? step.inModal) : step.inModal
}

export function stepView(step: TourStep, ctx: TourContext): StepView {
  const vi = getLocale() === 'vi'
  const title = vi ? step.viTitle : step.title
  const body = vi ? step.viBody : step.body
  const rows = vi ? (step.viRows ?? step.rows) : step.rows
  const base: StepView = { title, body, rows, layout: step.layout, targets: targetsOf(step) }
  if (step.nodeType) {
    const node = `[data-tour="canvas-node-${step.nodeType}"]`
    if (ctx.selectedNodeType !== step.nodeType) {
      return {
        title,
        body: tr(`Nhấp vào node **${nodeLabel(step.nodeType)}** để mở bảng thiết lập.`, `Click the **${nodeLabel(step.nodeType)}** node to open its settings.`),
        targets: [node],
      }
    }
    const guided = guideOf(step, ctx)
    return {
      ...base,
      guide: vi ? step.viGuide : step.guide,
      tip: vi ? step.viTip : step.tip,
      targets: ['.fi', node],
      focus: guided?.focus,
      focusOption: guided?.option,
      guideIndex: guided?.index,
      guideWarn: guided?.warn,
      hideHint: !guided?.focus,
    }
  }
  if (step.id === 'watch' && (ctx.runStatus === 'failed' || ctx.runStatus === 'cancelled')) {
    const statusText = ctx.runStatus === 'failed' ? tr('thất bại', 'failed') : tr('đã hủy', 'cancelled')
    return {
      ...base,
      body: tr(
        `Lượt chạy **${statusText}**. Hãy kiểm tra tab **Lỗi** và **Chạy**, sửa lại pipeline rồi nhấn **Chạy** lần nữa.`,
        `The run **${ctx.runStatus}**. Check **Errors** and **Run**, fix the pipeline, then press **Run** again.`,
      ),
    }
  }
  if (step.id === 'fetch') return { ...base, from: `[data-tour="resource-${DATASET_KEY}"]` }
  if (step.id === 'nodes') {
    const type = nextNodeType(ctx.spec)
    if (!type) return base
    const item = `[data-tour="node-${type}"]`
    return {
      ...base,
      body: tr(`Kéo node **${nodeLabel(type)}** lên canvas.`, `Drag **${nodeLabel(type)}** onto the canvas.`),
      targets: [item, '.ed-canvas'],
      from: item,
    }
  }
  return base
}

function hasFetchNode(spec: GraphSpec) {
  return spec.nodes.some((node) => node.type === 'fetch_internal' && node.params?.key === DATASET_KEY)
}

function hasAllNodes(spec: GraphSpec) {
  return PIPELINE_TYPES.every((type) => spec.nodes.some((node) => node.type === type))
}

export function isChain(spec: GraphSpec) {
  const expected = ['fetch_internal', ...PIPELINE_TYPES]
  const start = spec.nodes.find((node) => node.type === 'fetch_internal' && node.params?.key === DATASET_KEY)
  if (!start) return false
  const seen = new Set<string>()
  let current: string | undefined = start.id
  const types: string[] = []
  while (current && !seen.has(current)) {
    seen.add(current)
    const node = spec.nodes.find((n) => n.id === current)
    if (!node) return false
    types.push(node.type)
    current = spec.connections.find((c) => c.from === current)?.to
  }
  return types.length === expected.length && types.every((type, index) => type === expected[index])
}

function sameValue(expected: unknown, actual: unknown): boolean {
  if (typeof expected === 'string') return typeof actual === 'string' && actual === actual.trim() && actual.replace(/\s+/g, '') === expected.replace(/\s+/g, '')
  if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length && expected.every((item, index) => sameValue(item, actual[index]))
  if (expected && typeof expected === 'object') {
    if (!actual || typeof actual !== 'object') return false
    const entries = Object.entries(expected)
    return entries.length === Object.keys(actual).length && entries.every(([key, value]) => sameValue(value, (actual as Record<string, unknown>)[key]))
  }
  return expected === actual
}

function nodeConfigured(type: PipelineType) {
  return (ctx: TourContext) => {
    const node = ctx.spec.nodes.find((n) => n.type === type)
    return Boolean(node) && Object.entries(PIPELINE_PARAMS[type]).every(([key, value]) => sameValue(value, node?.params?.[key]))
  }
}

const field = (name: string) => `[data-tour="field-${name}"]`
const slotSel = (path: string) => `[data-tour="fx-slot-${path}"]`
const aggField = field('aggregations')

const padded = (value: unknown, expected: string) => typeof value === 'string' && value !== expected && value.trim() === expected
const paddedIn = (value: unknown, expected: string) => Array.isArray(value) && value.some((item) => padded(item, expected))
const spaceWarn = (expected: string) =>
  tr(`Có khoảng trắng thừa ở đầu hoặc cuối. Hãy xóa để chỉ còn \`${expected}\`.`, `There is extra space at the start or end. Remove it so only \`${expected}\` remains.`)

function slotState(path: string) {
  const el = document.querySelector<HTMLElement>(slotSel(path))
  return { kind: el?.dataset.kind, val: el?.dataset.val }
}

function filterFocus(): GuideFocus {
  const root = slotState('root')
  if (!root.kind) return { index: 0, focus: field('expression') }
  if (root.kind !== 'cmp') return { index: 0, focus: `${slotSel('root')} > .tk`, option: '@cmp' }
  const first = slotState('0')
  if (first.kind !== 'col' || first.val !== 'rating') return { index: 1, focus: slotSel('0'), option: 'rating' }
  if (root.val !== '>=') return { index: 2, focus: `${slotSel('root')} > .fx-line > .tk-op`, option: '>=' }
  const last = slotState('1')
  if (last.kind !== 'num' || last.val !== '4.5') return { index: 3, focus: slotSel('1'), option: last.kind === 'num' ? undefined : '@num' }
  return { index: 3, focus: slotSel('1') }
}

function deriveFocus(params: Record<string, unknown>): GuideFocus {
  if (padded(params.column, 'inventory_value')) return { index: 0, focus: field('column'), warn: spaceWarn('inventory_value') }
  if (params.column !== 'inventory_value') return { index: 0, focus: field('column') }
  const root = slotState('root')
  if (!root.kind) return { index: 1, focus: field('expression') }
  if (root.kind !== 'bin') return { index: 1, focus: `${slotSel('root')} > .tk`, option: '@bin' }
  const first = slotState('0')
  if (first.kind !== 'col' || first.val !== 'price') return { index: 2, focus: slotSel('0'), option: 'price' }
  const last = slotState('1')
  return { index: 3, focus: slotSel('1'), option: last.kind === 'col' && last.val === 'stock' ? undefined : 'stock' }
}

function groupFocus(params: Record<string, unknown>): GuideFocus {
  if (paddedIn(params.by, 'category')) return { index: 0, focus: field('by'), warn: spaceWarn('category') }
  if (!sameValue(PIPELINE_PARAMS.group_by.by, params.by)) return { index: 0, focus: field('by'), option: 'category' }
  const aggs = params.aggregations && typeof params.aggregations === 'object' ? (params.aggregations as Record<string, unknown>) : {}
  const keys = Object.keys(aggs)
  const rows = document.querySelectorAll(`${aggField} .kv-row`).length
  const row = (position: number) => `${aggField} .kv-row:nth-child(${position + 1})`
  const wanted: [string, string][] = [
    ['inventory_value', 'sum'],
    ['rating', 'mean'],
  ]
  for (let i = 0; i < wanted.length; i++) {
    const [column, fn] = wanted[i]
    if (aggs[column] === fn) continue
    const spaced = keys.findIndex((key) => padded(key, column))
    if (spaced >= 0) return { index: i + 1, focus: `${row(spaced)} > :nth-child(1)`, warn: spaceWarn(column) }
    const at = keys.indexOf(column)
    if (at >= 0) return { index: i + 1, focus: `${row(at)} > :nth-child(2)`, option: fn }
    if (rows > keys.length) return { index: i + 1, focus: `${row(rows - 1)} > :nth-child(1)`, option: column }
    return { index: i + 1, focus: `${aggField} .kv-add` }
  }
  return { index: wanted.length, focus: aggField }
}

function sortFocus(params: Record<string, unknown>): GuideFocus {
  if (paddedIn(params.by, 'inventory_value')) return { index: 0, focus: field('by'), warn: spaceWarn('inventory_value') }
  if (!sameValue(PIPELINE_PARAMS.sort.by, params.by)) return { index: 0, focus: field('by'), option: 'inventory_value' }
  return { index: 1, focus: field('descending') }
}

function outputFocus(params: Record<string, unknown>): GuideFocus {
  if (padded(params.key, RESULT_KEY)) return { index: 0, focus: field('key'), warn: spaceWarn(RESULT_KEY) }
  return { index: 0, focus: field('key') }
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    bookend: true,
    title: 'Quick tour',
    viTitle: 'Hướng dẫn nhanh',
    body: 'About 3 minutes: import a dataset, build a pipeline, run it and export the result.',
    viBody: 'Chỉ khoảng 3 phút: nhập một dataset, thiết kế pipeline, chạy xử lý và tải kết quả về máy.',
    rows: [
      { label: 'Resource', value: 'A dataset' },
      { label: 'Node', value: 'One operation on data' },
      { label: 'Pipeline', value: 'Nodes connected left to right' },
    ],
    viRows: [
      { label: 'Tài nguyên', value: 'Một dataset lưu trong Workspace' },
      { label: 'Node', value: 'Một bước xử lý dữ liệu' },
      { label: 'Pipeline', value: 'Các node nối từ trái sang phải' },
    ],
  },
  {
    id: 'import',
    title: 'Import a dataset',
    viTitle: 'Nhập một dataset',
    body: 'Click **Import dataset** and choose `sample_products.csv`.',
    viBody: 'Nhấp **Nhập dataset** và chọn file `sample_products.csv`.',
    inModal: {
      body: 'Choose the file, keep the key, then press **Import**.',
      rows: [
        { label: 'File', value: 'sample_products.csv' },
        { label: 'Key', value: DATASET_KEY },
      ],
    },
    viInModal: {
      body: 'Chọn file mẫu, giữ nguyên tên định danh rồi nhấn **Nhập**.',
      rows: [
        { label: 'File', value: 'sample_products.csv' },
        { label: 'Tên định danh', value: DATASET_KEY },
      ],
    },
    outcome: 'Saved as a **resource** that any pipeline here can read by name.',
    viOutcome: 'Đã lưu thành **tài nguyên** để mọi pipeline trong Workspace đọc theo tên.',
    target: '[data-tour="rs-import"]',
    ensureSidebar: 'resources',
    action: 'download-sample',
    hint: 'click',
    assist: 'import',
    isDone: (ctx) => ctx.resourceKeys.includes(DATASET_KEY),
  },
  {
    id: 'preview',
    title: 'Preview it',
    viTitle: 'Xem trước dữ liệu',
    body: `Click **${DATASET_KEY}** to look at its columns.`,
    viBody: `Nhấp vào **${DATASET_KEY}** để xem cấu trúc các cột và dữ liệu.`,
    target: `[data-tour="resource-${DATASET_KEY}"]`,
    focusAfter: '[data-tour="dock"]',
    ensureSidebar: 'resources',
    advanceOnClick: true,
    hint: 'click',
    assist: 'click',
  },
  {
    id: 'fetch',
    title: 'Drag it onto the canvas',
    viTitle: 'Kéo dataset lên canvas',
    body: `Drag **${DATASET_KEY}** from the sidebar onto the canvas.`,
    viBody: `Kéo **${DATASET_KEY}** từ thanh bên trái thả lên vùng canvas.`,
    outcome: 'It becomes a **Source** node, the source of your pipeline.',
    viOutcome: 'Dataset đã trở thành node **Nguồn** bắt đầu cho pipeline của bạn.',
    autoMs: 4500,
    target: [`[data-tour="resource-${DATASET_KEY}"]`, '.ed-canvas'],
    ensureSidebar: 'resources',
    closeInspectors: true,
    hideInspector: true,
    hint: 'drag',
    assist: 'drop-fetch',
    isDone: (ctx) => hasFetchNode(ctx.spec),
  },
  {
    id: 'nodes',
    title: 'Add the processing nodes',
    viTitle: 'Thêm các node xử lý',
    body: 'Drag these 5 nodes onto the canvas.',
    viBody: 'Kéo lần lượt 5 node xử lý sau lên canvas.',
    layout: 'checklist',
    outcome: 'All five nodes are placed. Next, wire them together.',
    viOutcome: 'Đã đặt đủ 5 node. Tiếp theo, hãy nối chúng lại với nhau.',
    autoMs: 4500,
    target: '.ed-canvas',
    ensureSidebar: 'nodes',
    closeInspectors: true,
    hideInspector: true,
    hint: 'drag',
    assist: 'drop-nodes',
    allow: ['remove', 'menu-delete'],
    isDone: (ctx) => hasAllNodes(ctx.spec),
  },
  {
    id: 'connect',
    title: 'Connect them in order',
    viTitle: 'Kết nối theo đúng thứ tự',
    body: 'Drag from a node’s **right dot** to the next node’s **left dot**.',
    viBody: 'Kéo dây từ **chấm tròn bên phải** của node trước sang **chấm tròn bên trái** của node tiếp theo.',
    layout: 'chain',
    outcome: 'Each node now receives the output of the one before it.',
    viOutcome: 'Mỗi node giờ đã nhận dữ liệu đầu ra từ bước ngay trước nó.',
    target: '.react-flow',
    closeInspectors: true,
    hideInspector: true,
    hint: 'connect',
    assist: 'connect',
    allow: ['remove', 'menu-delete'],
    isDone: (ctx) => isChain(ctx.spec),
  },
  {
    id: 'layout',
    title: 'Tidy the canvas',
    viTitle: 'Sắp xếp gọn canvas',
    body: 'Click **Auto layout** to line the nodes up from left to right.',
    viBody: 'Nhấp **Tự căn chỉnh** để tự động xếp các node thẳng hàng từ trái sang phải.',
    outcome: 'Use it any time the canvas gets messy.',
    viOutcome: 'Bạn có thể dùng nút này bất cứ lúc nào khi canvas trở nên lộn xộn.',
    target: '[data-tour="auto-layout"]',
    closeInspectors: true,
    hideInspector: true,
    advanceOnClick: true,
    hint: 'click',
    assist: 'click',
  },
  {
    id: 'errors',
    title: 'Find what is missing',
    viTitle: 'Kiểm tra các mục còn thiếu',
    body: 'Nodes marked **!** still need settings. The **Errors** tab lists them; click one to jump to its node.',
    viBody: 'Các node có dấu **!** vẫn cần thiết lập tham số. Tab **Lỗi** liệt kê đầy đủ - nhấp vào một thẻ để nhảy thẳng tới node đó.',
    target: '[data-tour="dock"]',
    ensureDock: 'errors',
  },
  {
    id: 'cfg-filter',
    title: 'Set up Filter',
    viTitle: 'Thiết lập Lọc dòng',
    body: '',
    viBody: '',
    guide: [
      'Click the empty box under **Condition** and choose {comparison}.',
      'In the first slot pick the column [rating].',
      'Set the middle word to {is at least}.',
      'In the last slot choose {a number} and type `4.5`.',
    ],
    viGuide: [
      'Nhấp vào ô trống dưới **Điều kiện lọc** rồi chọn {so sánh}.',
      'Ở ô đầu tiên, chọn cột [rating].',
      'Đổi từ ở giữa thành {từ} (tức là ≥).',
      'Ở ô cuối, chọn {một số} rồi gõ `4.5`.',
    ],
    tip: 'Faster: click the **</>** button, type `rating >= 4.5` and press Enter.',
    viTip: 'Nhanh hơn: nhấp nút **</>**, gõ `rating >= 4.5` rồi nhấn Enter.',
    nodeType: 'filter',
    guideFocus: filterFocus,
    hint: 'click',
    assist: 'fill-node',
    isDone: nodeConfigured('filter'),
  },
  {
    id: 'cfg-derive',
    title: 'Set up Formula',
    viTitle: 'Thiết lập Công thức',
    body: '',
    viBody: '',
    guide: [
      'Type `inventory_value` in **New column name**.',
      'Click the empty box under **Formula** and choose {calculation}.',
      'First slot: pick [price]. The operator is already {×}.',
      'Last slot: pick [stock].',
    ],
    viGuide: [
      'Gõ `inventory_value` vào ô **Tên cột mới**.',
      'Nhấp vào ô trống dưới **Công thức** rồi chọn {phép tính}.',
      'Ô đầu tiên: chọn [price]. Phép tính đã là {×} sẵn.',
      'Ô cuối: chọn [stock].',
    ],
    tip: 'Faster: click the **</>** button, type `price * stock` and press Enter.',
    viTip: 'Nhanh hơn: nhấp nút **</>**, gõ `price * stock` rồi nhấn Enter.',
    outcome: 'The new column is available to every node after this one.',
    viOutcome: 'Cột mới tạo sẽ có sẵn cho mọi node đứng sau bước này.',
    nodeType: 'derive',
    guideFocus: deriveFocus,
    hint: 'click',
    assist: 'fill-node',
    isDone: nodeConfigured('derive'),
  },
  {
    id: 'cfg-group_by',
    title: 'Set up Group by',
    viTitle: 'Thiết lập Nhóm dữ liệu',
    body: '',
    viBody: '',
    guide: [
      'Under **Group by**, open the list and pick [category].',
      'Click **+ Add calculation**, pick [inventory_value] and set the function to {Sum}.',
      'Click **+ Add calculation** again, pick [rating] and set the function to {Average}.',
    ],
    viGuide: [
      'Ở mục **Nhóm theo**, mở danh sách và chọn [category].',
      'Nhấp **+ Thêm phép tính**, chọn cột [inventory_value] và đặt hàm là {Tổng (Sum)}.',
      'Nhấp **+ Thêm phép tính** lần nữa, chọn [rating] và đặt hàm là {Trung bình (Mean)}.',
    ],
    outcome: 'One row per category, with its total inventory value and average rating.',
    viOutcome: 'Mỗi danh mục sẽ gom thành một dòng kèm tổng giá trị tồn kho và điểm đánh giá trung bình.',
    nodeType: 'group_by',
    guideFocus: groupFocus,
    hint: 'click',
    assist: 'fill-node',
    isDone: nodeConfigured('group_by'),
  },
  {
    id: 'cfg-sort',
    title: 'Set up Sort',
    viTitle: 'Thiết lập Sắp xếp',
    body: '',
    viBody: '',
    guide: [
      'Under **Sort by**, pick [inventory_value].',
      'Turn on **Largest first**.',
    ],
    viGuide: [
      'Ở mục **Sắp xếp theo**, chọn [inventory_value].',
      'Bật **Từ lớn đến nhỏ**.',
    ],
    nodeType: 'sort',
    guideFocus: sortFocus,
    hint: 'click',
    assist: 'fill-node',
    isDone: nodeConfigured('sort'),
  },
  {
    id: 'cfg-push_internal',
    title: 'Set up Output',
    viTitle: 'Thiết lập Đầu ra',
    body: '',
    viBody: '',
    guide: ['Type `category_summary` in **Dataset name**.'],
    viGuide: ['Gõ `category_summary` vào ô **Tên Dataset**.'],
    nodeType: 'push_internal',
    guideFocus: outputFocus,
    hint: 'click',
    assist: 'fill-node',
    isDone: nodeConfigured('push_internal'),
  },
  {
    id: 'run',
    title: 'Run it',
    viTitle: 'Chạy pipeline',
    body: 'Press **Run** (Ctrl/Cmd + Enter).',
    viBody: 'Nhấn nút **Chạy** (hoặc tổ hợp Ctrl/Cmd + Enter).',
    target: '[data-tour="run-btn"]',
    hint: 'click',
    assist: 'run',
    allow: ['run'],
    isDone: (ctx) => ctx.hasRun,
  },
  {
    id: 'watch',
    title: 'Watch it progress',
    viTitle: 'Theo dõi tiến độ thực thi',
    body: 'Wait for the run to show **completed**.',
    viBody: 'Đợi cho đến khi trạng thái lượt chạy chuyển sang **hoàn tất**.',
    outcome: `**${RESULT_KEY}** is now in **Resources**.`,
    viOutcome: `Dataset **${RESULT_KEY}** đã xuất hiện trong mục **Tài nguyên**.`,
    target: ['[data-tour="dock"]', '[data-tour="rail-resources"]'],
    ensureDock: 'run',
    ensureSidebar: 'resources',
    isDone: (ctx) => ctx.runStatus === 'completed',
  },
  {
    id: 'result',
    title: 'Inspect the result',
    viTitle: 'Kiểm tra kết quả',
    body: `Click **${RESULT_KEY}** to preview it. **Electronics** should come first (about 29,725.87).`,
    viBody: `Nhấp vào **${RESULT_KEY}** để xem kết quả. Nhóm **Electronics** sẽ đứng đầu (khoảng 29,725.87).`,
    outcome: 'Electronics leads because it has the highest total of price × stock among products rated 4.5 or higher.',
    viOutcome: 'Electronics dẫn đầu vì có tổng giá trị tồn kho (price × stock) cao nhất trong các sản phẩm đạt đánh giá từ 4.5 trở lên.',
    target: `[data-tour="resource-${RESULT_KEY}"]`,
    focusAfter: '[data-tour="dock"]',
    ensureSidebar: 'resources',
    advanceOnClick: true,
    hint: 'click',
    assist: 'click',
  },
  {
    id: 'export',
    title: 'Export it',
    viTitle: 'Xuất kết quả về máy',
    body: 'Click the **export icon**.',
    viBody: 'Nhấp vào **biểu tượng xuất file** bên cạnh tên dataset.',
    outcome: 'The file is downloading. Check your downloads folder.',
    viOutcome: 'File đang được tải xuống, hãy kiểm tra thư mục tải xuống của bạn.',
    inModal: { body: 'Choose a format, then press **Download**.' },
    viInModal: { body: 'Chọn định dạng mong muốn rồi nhấn **Tải xuống**.' },
    target: `[data-tour="resource-${RESULT_KEY}"] [data-tour="resource-export"]`,
    ensureSidebar: 'resources',
    hint: 'click',
    assist: 'click',
    doneEvent: TOUR_EXPORT_DONE_EVENT,
  },
  {
    id: 'done',
    bookend: true,
    title: 'You are all set',
    viTitle: 'Bạn đã sẵn sàng!',
    body: 'Replay this tour any time from the **Tour** button.',
    viBody: 'Bạn có thể mở lại hướng dẫn này bất cứ lúc nào từ menu **Trợ giúp (?)**.',
    rows: [
      { label: 'History', value: 'Every run and its events' },
      { label: 'Share', value: 'Invite teammates' },
      { label: '?', value: 'Keyboard shortcuts' },
    ],
    viRows: [
      { label: 'Lịch sử', value: 'Xem lại mọi lượt chạy & nhật ký' },
      { label: 'Chia sẻ', value: 'Mời đồng đội cùng làm việc' },
      { label: '?', value: 'Bảng phím tắt & tài liệu' },
    ],
  },
]
