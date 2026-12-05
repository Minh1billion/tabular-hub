import { GraphSpec } from '@/modules/editor/types'
import { ValidateResponse } from '@/modules/runs/types'
import { TOUR_EXPORT_DONE_EVENT } from './events'
import { nodeLabel } from '../editor/nodes/lib/nodeMeta'

export const DATASET_KEY = 'sample_products'
export const RESULT_KEY = 'category_summary'

export const PIPELINE_TYPES = ['filter', 'derive', 'group_by', 'sort', 'push_internal'] as const
export type PipelineType = (typeof PIPELINE_TYPES)[number]

const NODE_PURPOSE: Record<PipelineType, string> = {
  filter: 'It keeps only the rows that match a condition.',
  derive: 'It adds a new column computed from existing ones.',
  group_by: 'It collapses rows into one row per group.',
  sort: 'It orders the rows.',
  push_internal: 'It saves the result as a new dataset.',
}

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

export interface TourStep {
  id: string
  title: string
  body: string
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

export function stepView(step: TourStep, ctx: TourContext): StepView {
  const base: StepView = { title: step.title, body: step.body, targets: targetsOf(step) }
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
      body: `The run **${ctx.runStatus}**. Check the **Errors** and **History** tabs to see why, fix the pipeline and press **Run** again.`,
    }
  }
  if (step.id === 'fetch') return { ...base, from: `[data-tour="resource-${DATASET_KEY}"]` }
  if (step.id === 'nodes') {
    const type = nextNodeType(ctx.spec)
    if (!type) return base
    const placed = PIPELINE_TYPES.filter((t) => ctx.spec.nodes.some((node) => node.type === t)).length
    const item = `[data-tour="node-${type}"]`
    return {
      title: step.title,
      body: `Drag **${nodeLabel(type)}** onto the canvas (${placed + 1} of ${PIPELINE_TYPES.length}). ${NODE_PURPOSE[type]} Press **/** to search.`,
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
    body: 'In about 3 minutes you will import a dataset, build a 5-step pipeline, **run** it and **export** the result. Three ideas first: a **resource** is a dataset, a **node** is one operation on it, and a **pipeline** is nodes connected left to right.',
  },
  {
    id: 'import',
    title: 'Import a dataset',
    body: `Click **Import dataset**, pick \`sample_products.csv\` and keep the name \`${DATASET_KEY}\`. The dialog also lets you choose the format and whether to overwrite an existing dataset.`,
    outcome: 'The file is stored as a **resource**. Any pipeline in this workspace can read it by name.',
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
    body: `Click **${DATASET_KEY}** to open a read-only preview. Look at the column names and types: \`category\`, \`price\`, \`stock\` and \`rating\` are used next.`,
    outcome: 'Previews load one page at a time, so large datasets stay fast. You can drag and resize this panel.',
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
    body: `Drag **${DATASET_KEY}** from the sidebar onto the **canvas**. A resource becomes a **Load dataset** node, the source of your pipeline.`,
    outcome: 'Every pipeline starts from a source node. Data flows from left to right.',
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
    body: 'Drag these 5 nodes onto the canvas: **Filter rows** keeps matching rows, **Calculate column** adds a column, **Group & summarize** aggregates, **Sort rows** orders, **Save as dataset** saves the result. Press **/** to search.',
    outcome: 'All five nodes are on the canvas. Next you wire them together.',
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
    body: 'Drag from a node’s **right dot** to the next node’s **left dot**: **Load dataset → Filter rows → Calculate column → Group & summarize → Sort rows → Save as dataset**.',
    outcome: 'The chain is complete. Each node receives the output of the node before it, so order matters.',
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
    body: 'Nodes with a **!** badge still need settings. The **Errors** tab lists each problem, and clicking one jumps to its node. You will fix them one node at a time.',
    target: '[data-tour="dock"]',
    ensureDock: 'errors',
  },
  {
    id: 'cfg-filter',
    title: 'Set up Filter rows',
    body: 'Pick the column **rating**, choose the operator **≥** and type the value **4.5**.',
    outcome: 'Rows rated below 4.5 are dropped before the next node sees the data.',
    nodeType: 'filter',
    hint: 'click',
    assist: 'fill-node',
    isDone: nodeConfigured('filter'),
  },
  {
    id: 'cfg-derive',
    title: 'Set up Calculate column',
    body: 'Set **New column name** to `inventory_value`, then in **Formula** pick **price**, choose **×** and pick **stock**.',
    outcome: 'A new column `inventory_value` now exists. Each node’s inspector lists the columns available at that point in the chain.',
    nodeType: 'derive',
    hint: 'click',
    assist: 'fill-node',
    isDone: nodeConfigured('derive'),
  },
  {
    id: 'cfg-group_by',
    title: 'Set up Group & summarize',
    body: 'Set **Group by** to `category`, then add calculations: `inventory_value` → **Sum** and `rating` → **Average**.',
    outcome: 'The data now has one row per category, with the total inventory value and the average rating.',
    nodeType: 'group_by',
    hint: 'click',
    assist: 'fill-node',
    isDone: nodeConfigured('group_by'),
  },
  {
    id: 'cfg-sort',
    title: 'Set up Sort rows',
    body: 'Set **Sort by** to `inventory_value` and turn on **Largest first**.',
    outcome: 'The biggest categories come first, so Electronics should lead.',
    nodeType: 'sort',
    hint: 'click',
    assist: 'fill-node',
    isDone: nodeConfigured('sort'),
  },
  {
    id: 'cfg-push_internal',
    title: 'Set up Save as dataset',
    body: `Set **Dataset name** to \`${RESULT_KEY}\`. This is the name of the output dataset.`,
    outcome: 'The output name is set. After the run it will appear in **Resources**, ready to preview and export.',
    nodeType: 'push_internal',
    hint: 'click',
    assist: 'fill-node',
    isDone: nodeConfigured('push_internal'),
  },
  {
    id: 'run',
    title: 'Run it',
    body: 'Press **Run** (Ctrl/Cmd + Enter). The pipeline is validated first, and if something is missing the **Errors** tab opens instead.',
    outcome: 'The run is queued and a worker picks it up. Changes are autosaved, so the run uses exactly what you see.',
    target: '[data-tour="run-btn"]',
    hint: 'click',
    assist: 'run',
    isDone: (ctx) => ctx.hasRun,
  },
  {
    id: 'watch',
    title: 'Watch it progress',
    body: 'The **Run** tab lists events as they happen: validating, parsing, compiled, then each node starting and finishing. Wait for **completed**.',
    outcome: `**${RESULT_KEY}** was written to **Resources**. The **HISTORY** line in the output lists every step that produced it.`,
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
    body: 'Click the **export icon**, choose a format, then press **Download**.',
    outcome: 'Exports run as background jobs too, so this one is also listed in **History**.',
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
    body: 'Next: **History** lists every run, **Share** invites teammates (viewers can look, members can edit) and **?** shows shortcuts. Try changing the rating threshold in **filter** and press **Run** again. Replay this tour from the **Tour** button.',
  },
]
