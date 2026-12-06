import { GraphSpec } from '@/modules/editor/types'
import { ValidateResponse } from '@/modules/runs/types'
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

export interface TourStep {
  id: string
  title: string
  body: string
  rows?: TourRow[]
  layout?: TourLayout
  inModal?: { body: string; rows?: TourRow[] }
  target?: string | string[]
  ensureSidebar?: 'nodes' | 'resources'
  ensureDock?: 'errors' | 'run'
  action?: 'download-sample'
  hint?: 'click' | 'drag' | 'connect'
  assist?: 'click' | 'import' | 'drop-fetch' | 'drop-nodes' | 'connect' | 'fill-node' | 'run'
  bookend?: boolean
  outcome?: string
  autoMs?: number
  focusAfter?: string
  nodeType?: PipelineType
  advanceOnClick?: boolean
  closeInspectors?: boolean
  hideInspector?: boolean
  doneEvent?: string
  isDone?: (ctx: TourContext) => boolean
}

export function targetsOf(step: TourStep): string[] {
  if (!step.target) return []
  return Array.isArray(step.target) ? step.target : [step.target]
}

export interface StepView {
  title: string
  body: string
  rows?: TourRow[]
  layout?: TourLayout
  targets: string[]
  from?: string
  hideHint?: boolean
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

export function stepView(step: TourStep, ctx: TourContext): StepView {
  const base: StepView = { title: step.title, body: step.body, rows: step.rows, layout: step.layout, targets: targetsOf(step) }
  if (step.nodeType) {
    const node = `[data-tour="canvas-node-${step.nodeType}"]`
    if (ctx.selectedNodeType !== step.nodeType) {
      return { title: step.title, body: `Click the **${nodeLabel(step.nodeType)}** node to open its settings.`, targets: [node] }
    }
    return { ...base, targets: ['.fi', node], hideHint: true }
  }
  if (step.id === 'watch' && (ctx.runStatus === 'failed' || ctx.runStatus === 'cancelled')) {
    return {
      ...base,
      body: `The run **${ctx.runStatus}**. Check **Errors** and **History**, fix the pipeline, then press **Run** again.`,
    }
  }
  if (step.id === 'fetch') return { ...base, from: `[data-tour="resource-${DATASET_KEY}"]` }
  if (step.id === 'nodes') {
    const type = nextNodeType(ctx.spec)
    if (!type) return base
    const item = `[data-tour="node-${type}"]`
    return {
      ...base,
      body: `Drag **${nodeLabel(type)}** onto the canvas.`,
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

function isFilled(value: unknown) {
  if (value === undefined || value === null || value === '') return false
  if (Array.isArray(value)) return value.length > 0
  if (typeof value === 'object') return Object.keys(value as object).length > 0
  return true
}

function nodeConfigured(type: PipelineType) {
  return (ctx: TourContext) => {
    const node = ctx.spec.nodes.find((n) => n.type === type)
    return Boolean(node) && Object.keys(PIPELINE_PARAMS[type]).every((key) => isFilled(node?.params?.[key]))
  }
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    bookend: true,
    title: 'Quick tour',
    body: 'About 3 minutes: import a dataset, build a pipeline, run it and export the result.',
    rows: [
      { label: 'Resource', value: 'A dataset' },
      { label: 'Node', value: 'One operation on data' },
      { label: 'Pipeline', value: 'Nodes connected left to right' },
    ],
  },
  {
    id: 'import',
    title: 'Import a dataset',
    body: 'Click **Import dataset** and choose `sample_products.csv`.',
    inModal: {
      body: 'Choose the file, keep the key, then press **Import**.',
      rows: [
        { label: 'File', value: 'sample_products.csv' },
        { label: 'Key', value: DATASET_KEY },
      ],
    },
    outcome: 'Saved as a **resource** that any pipeline here can read by name.',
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
    body: `Click **${DATASET_KEY}** to look at its columns.`,
    target: `[data-tour="resource-${DATASET_KEY}"]`,
    focusAfter: '.ri',
    ensureSidebar: 'resources',
    advanceOnClick: true,
    hint: 'click',
    assist: 'click',
  },
  {
    id: 'fetch',
    title: 'Drag it onto the canvas',
    body: `Drag **${DATASET_KEY}** from the sidebar onto the canvas.`,
    outcome: 'It becomes a **Source** node, the source of your pipeline.',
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
    body: 'Drag these 5 nodes onto the canvas.',
    layout: 'checklist',
    outcome: 'All five nodes are placed. Next, wire them together.',
    autoMs: 4500,
    target: '.ed-canvas',
    ensureSidebar: 'nodes',
    closeInspectors: true,
    hideInspector: true,
    hint: 'drag',
    assist: 'drop-nodes',
    isDone: (ctx) => hasAllNodes(ctx.spec),
  },
  {
    id: 'connect',
    title: 'Connect them in order',
    body: 'Drag from a node’s **right dot** to the next node’s **left dot**.',
    layout: 'chain',
    outcome: 'Each node now receives the output of the one before it.',
    target: '.react-flow',
    closeInspectors: true,
    hideInspector: true,
    hint: 'connect',
    assist: 'connect',
    isDone: (ctx) => isChain(ctx.spec),
  },
  {
    id: 'errors',
    title: 'Find what is missing',
    body: 'Nodes marked **!** still need settings. The **Errors** tab lists them; click one to jump to its node.',
    target: '[data-tour="dock"]',
    ensureDock: 'errors',
  },
  {
    id: 'cfg-filter',
    title: 'Set up Filter',
    body: '',
    rows: [
      { label: 'Column', value: 'rating' },
      { label: 'Operator', value: '≥' },
      { label: 'Value', value: '4.5' },
    ],
    nodeType: 'filter',
    hint: 'click',
    assist: 'fill-node',
    isDone: nodeConfigured('filter'),
  },
  {
    id: 'cfg-derive',
    title: 'Set up Formula',
    body: '',
    rows: [
      { label: 'New column name', value: 'inventory_value' },
      { label: 'Formula', value: 'price × stock' },
    ],
    outcome: 'The new column is available to every node after this one.',
    nodeType: 'derive',
    hint: 'click',
    assist: 'fill-node',
    isDone: nodeConfigured('derive'),
  },
  {
    id: 'cfg-group_by',
    title: 'Set up Group by',
    body: '',
    rows: [
      { label: 'Group by', value: 'category' },
      { label: 'Sum', value: 'inventory_value' },
      { label: 'Average', value: 'rating' },
    ],
    outcome: 'One row per category, with its total inventory value and average rating.',
    nodeType: 'group_by',
    hint: 'click',
    assist: 'fill-node',
    isDone: nodeConfigured('group_by'),
  },
  {
    id: 'cfg-sort',
    title: 'Set up Sort',
    body: '',
    rows: [
      { label: 'Sort by', value: 'inventory_value' },
      { label: 'Largest first', value: 'On' },
    ],
    nodeType: 'sort',
    hint: 'click',
    assist: 'fill-node',
    isDone: nodeConfigured('sort'),
  },
  {
    id: 'cfg-push_internal',
    title: 'Set up Output',
    body: '',
    rows: [
      { label: 'Dataset name', value: RESULT_KEY },
    ],
    nodeType: 'push_internal',
    hint: 'click',
    assist: 'fill-node',
    isDone: nodeConfigured('push_internal'),
  },
  {
    id: 'run',
    title: 'Run it',
    body: 'Press **Run** (Ctrl/Cmd + Enter).',
    target: '[data-tour="run-btn"]',
    hint: 'click',
    assist: 'run',
    isDone: (ctx) => ctx.hasRun,
  },
  {
    id: 'watch',
    title: 'Watch it progress',
    body: 'Wait for the run to show **completed**.',
    outcome: `**${RESULT_KEY}** is now in **Resources**.`,
    target: ['[data-tour="dock"]', '[data-tour="rail-resources"]'],
    ensureDock: 'run',
    ensureSidebar: 'resources',
    isDone: (ctx) => ctx.runStatus === 'completed',
  },
  {
    id: 'result',
    title: 'Inspect the result',
    body: `Click **${RESULT_KEY}** to preview it. **Electronics** should come first (about 29,725.87).`,
    outcome: 'Electronics leads because it has the highest total of price × stock among products rated 4.5 or higher.',
    target: `[data-tour="resource-${RESULT_KEY}"]`,
    focusAfter: '.ri',
    ensureSidebar: 'resources',
    advanceOnClick: true,
    hint: 'click',
    assist: 'click',
  },
  {
    id: 'export',
    title: 'Export it',
    body: 'Click the **export icon**.',
    inModal: { body: 'Choose a format, then press **Download**.' },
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
    body: 'Replay this tour any time from the **Tour** button.',
    rows: [
      { label: 'History', value: 'Every run and its events' },
      { label: 'Share', value: 'Invite teammates' },
      { label: '?', value: 'Keyboard shortcuts' },
    ],
  },
]
