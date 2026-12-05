import { GraphSpec } from '@/modules/editor/types'
import { ValidateResponse } from '@/modules/runs/types'
import { TOUR_EXPORT_DONE_EVENT } from './events'

export const DATASET_KEY = 'sample_products'
export const RESULT_KEY = 'category_summary'

export const PIPELINE_TYPES = ['filter', 'derive', 'group_by', 'sort', 'push_internal'] as const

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
}

export interface TourStep {
  id: string
  title: string
  body: string
  target?: string | string[]
  ensureSidebar?: 'nodes' | 'resources'
  ensureDock?: 'errors' | 'run'
  action?: 'download-sample'
  hint?: 'click' | 'drag' | 'connect'
  assist?: 'click' | 'import' | 'drop-fetch' | 'drop-nodes' | 'connect' | 'fill' | 'run'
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
  targets: string[]
  from?: string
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

export function stepView(step: TourStep, ctx: TourContext): StepView {
  const base: StepView = { title: step.title, body: step.body, targets: targetsOf(step) }
  if (step.id === 'fetch') return { ...base, from: `[data-tour="resource-${DATASET_KEY}"]` }
  if (step.id === 'nodes') {
    const type = nextNodeType(ctx.spec)
    if (!type) return base
    const placed = PIPELINE_TYPES.filter((t) => ctx.spec.nodes.some((node) => node.type === t)).length
    const item = `[data-tour="node-${type}"]`
    return {
      title: step.title,
      body: `Drag **${type}** onto the canvas (${placed + 1} of ${PIPELINE_TYPES.length}). Press **/** to search.`,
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

function isConfigured(ctx: TourContext) {
  const filled = PIPELINE_TYPES.every((type) => {
    const node = ctx.spec.nodes.find((n) => n.type === type)
    return node && Object.keys(node.params ?? {}).length > 0
  })
  return filled && isChain(ctx.spec) && ctx.validation?.valid === true
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    title: 'Quick tour',
    body: 'Import a dataset, build a pipeline, **run** it and **export** the result. Every step is a real action.',
  },
  {
    id: 'import',
    title: '1. Import a dataset',
    body: `Click **Import dataset**, pick \`sample_products.csv\` and keep the name \`${DATASET_KEY}\`.`,
    target: '[data-tour="rs-import"]',
    ensureSidebar: 'resources',
    action: 'download-sample',
    hint: 'click',
    assist: 'import',
    isDone: (ctx) => ctx.resourceKeys.includes(DATASET_KEY),
  },
  {
    id: 'preview',
    title: '2. Preview it',
    body: `Click **${DATASET_KEY}** to browse its rows and columns.`,
    target: `[data-tour="resource-${DATASET_KEY}"]`,
    ensureSidebar: 'resources',
    advanceOnClick: true,
    hint: 'click',
    assist: 'click',
  },
  {
    id: 'fetch',
    title: '3. Drag it onto the canvas',
    body: `Drag **${DATASET_KEY}** from the sidebar onto the **canvas**. It becomes a \`fetch_internal\` node.`,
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
    title: '4. Add the processing nodes',
    body: 'Drag these 5 nodes onto the canvas: `filter`, `derive`, `group_by`, `sort`, `push_internal`. Press **/** to search.',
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
    title: '5. Connect them in order',
    body: 'Drag from a node’s **right dot** to the next node’s **left dot**: `fetch_internal → filter → derive → group_by → sort → push_internal`.',
    target: '.react-flow',
    closeInspectors: true,
    hideInspector: true,
    hint: 'connect',
    assist: 'connect',
    isDone: (ctx) => isChain(ctx.spec),
  },
  {
    id: 'configure',
    title: '6. Configure and validate',
    body: 'Nodes with a **!** badge still need settings, and the **Errors** tab lists them. Set them by hand, or let the tour fill them in.',
    target: ['[data-tour="dock"]', '.react-flow'],
    ensureDock: 'errors',
    assist: 'fill',
    isDone: isConfigured,
  },
  {
    id: 'run',
    title: '7. Run it',
    body: 'Press **Run** (Ctrl/Cmd + Enter).',
    target: '[data-tour="run-btn"]',
    hint: 'click',
    assist: 'run',
    isDone: (ctx) => ctx.hasRun,
  },
  {
    id: 'watch',
    title: '8. Watch it progress',
    body: 'The **Run** tab shows each node starting and finishing. Wait for **completed**, then **category_summary** appears in the **Resources** tab.',
    target: ['[data-tour="dock"]', '[data-tour="rail-resources"]'],
    ensureDock: 'run',
    ensureSidebar: 'resources',
    isDone: (ctx) => ctx.resourceKeys.includes(RESULT_KEY),
  },
  {
    id: 'result',
    title: '9. Inspect the result',
    body: `Click **${RESULT_KEY}** to preview it. **Electronics** should come first (about 29,725.87).`,
    target: `[data-tour="resource-${RESULT_KEY}"]`,
    ensureSidebar: 'resources',
    advanceOnClick: true,
    hint: 'click',
    assist: 'click',
  },
  {
    id: 'export',
    title: '10. Export it',
    body: 'Click the **export icon**, choose a format, then press **Download**.',
    target: `[data-tour="resource-${RESULT_KEY}"] [data-tour="resource-export"]`,
    ensureSidebar: 'resources',
    hint: 'click',
    assist: 'click',
    doneEvent: TOUR_EXPORT_DONE_EVENT,
  },
  {
    id: 'done',
    title: 'You are all set',
    body: 'Next: **History** for past runs, **Share** to invite a teammate, **?** for shortcuts. Replay this tour from the **Tour** button.',
  },
]
