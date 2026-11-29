import { GraphSpec } from '@/modules/editor/types'
import { ValidateResponse } from '@/modules/runs/types'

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
  target?: string
  ensureSidebar?: 'nodes' | 'resources'
  ensureDock?: 'errors' | 'run'
  action?: 'download-sample' | 'fill-params'
  advanceOnClick?: boolean
  isDone?: (ctx: TourContext) => boolean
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
    title: 'Take the 5-minute tour',
    body: 'You will import a small product dataset, build a 6-step pipeline, run it and export the result. Every step is a real action, nothing is simulated.',
  },
  {
    id: 'import',
    title: '1. Import a dataset',
    body: `Click “Import dataset”, choose sample_products.csv and keep the suggested name “${DATASET_KEY}”. Large files import in the background.`,
    target: '[data-tour="rs-import"]',
    ensureSidebar: 'resources',
    action: 'download-sample',
    isDone: (ctx) => ctx.resourceKeys.includes(DATASET_KEY),
  },
  {
    id: 'preview',
    title: '2. Preview it',
    body: 'Click the dataset to browse its rows and columns before using it anywhere.',
    target: `[data-tour="resource-${DATASET_KEY}"]`,
    ensureSidebar: 'resources',
    advanceOnClick: true,
  },
  {
    id: 'fetch',
    title: '3. Drag it onto the canvas',
    body: 'Drag the dataset from the sidebar onto the canvas. This creates a fetch_internal node already pointing at it.',
    target: '.react-flow',
    isDone: (ctx) => hasFetchNode(ctx.spec),
  },
  {
    id: 'nodes',
    title: '4. Add the processing steps',
    body: 'Open the Nodes library (press / to search) and drag these onto the canvas: filter, derive, group_by, sort, push_internal.',
    target: '[data-tour="tool-panel"]',
    ensureSidebar: 'nodes',
    isDone: (ctx) => hasAllNodes(ctx.spec),
  },
  {
    id: 'connect',
    title: '5. Connect them in order',
    body: 'Drag from a node’s output handle to the next node’s input: fetch_internal → filter → derive → group_by → sort → push_internal. Right-click a node or connection to delete it.',
    target: '.react-flow',
    isDone: (ctx) => isChain(ctx.spec),
  },
  {
    id: 'configure',
    title: '6. Configure and validate',
    body: 'The pipeline is validated automatically as you edit. Nodes missing settings are listed here with a red badge. Click a node to fill its parameters, or let the tour fill them for you.',
    target: '[data-tour="dock-errors"]',
    ensureDock: 'errors',
    action: 'fill-params',
    isDone: isConfigured,
  },
  {
    id: 'run',
    title: '7. Run it',
    body: 'Press Run (Ctrl/Cmd + Enter). It validates first, then queues the run so the canvas stays responsive.',
    target: '[data-tour="run-btn"]',
    isDone: (ctx) => ctx.hasRun,
  },
  {
    id: 'watch',
    title: '8. Watch it progress',
    body: 'The Run tab shows each node starting and finishing in real time. You can cancel a run here, and every run is kept in History.',
    target: '[data-tour="dock"]',
    ensureDock: 'run',
    isDone: (ctx) => ctx.resourceKeys.includes(RESULT_KEY),
  },
  {
    id: 'result',
    title: '9. Inspect the result',
    body: `The output is saved as the dataset “${RESULT_KEY}”. Click it to preview. Expect Electronics first (about 29,725.87), then Groceries, Furniture and Sports.`,
    target: `[data-tour="resource-${RESULT_KEY}"]`,
    ensureSidebar: 'resources',
    advanceOnClick: true,
  },
  {
    id: 'export',
    title: '10. Export it',
    body: 'Click the export icon, pick a format, and download the file when the export finishes.',
    target: `[data-tour="resource-${RESULT_KEY}"] [data-tour="resource-export"]`,
    ensureSidebar: 'resources',
    advanceOnClick: true,
  },
  {
    id: 'done',
    title: 'You are all set',
    body: 'Next, try the History tab for past runs, Share to invite a teammate, the keyboard shortcuts (? button) and Billing for plan limits. You can replay this tour any time from the Tour button.',
  },
]
