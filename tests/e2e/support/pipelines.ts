import { DATASET_KEY } from './constants'

export interface PipelineNode {
  id: string
  name: string
  type: string
  params: Record<string, unknown>
  position: { x: number; y: number }
}

export interface PipelineSpec {
  name: string
  nodes: PipelineNode[]
  connections: { from: string; to: string }[]
}

function chain(name: string, steps: Omit<PipelineNode, 'position' | 'id'>[]): PipelineSpec {
  const nodes = steps.map((step, index) => ({ ...step, id: `n${index + 1}`, position: { x: 80 + index * 190, y: 160 } }))
  return {
    name,
    nodes,
    connections: nodes.slice(1).map((node, index) => ({ from: nodes[index].id, to: node.id })),
  }
}

/** The smallest runnable pipeline: copy a dataset into a new one. */
export function copyPipeline(outputKey: string, name = 'E2E copy'): PipelineSpec {
  return chain(name, [
    { name: 'Read products', type: 'fetch_internal', params: { key: DATASET_KEY } },
    { name: 'Write output', type: 'push_internal', params: { key: outputKey } },
  ])
}

/**
 * Well-rated products -> inventory value per row -> total per category, largest first.
 * With data/sample_products.csv the result is 4 categories with Electronics on top.
 */
export function summaryPipeline(outputKey: string, name = 'E2E category summary'): PipelineSpec {
  return chain(name, [
    { name: 'Read products', type: 'fetch_internal', params: { key: DATASET_KEY } },
    { name: 'Top rated', type: 'filter', params: { expression: 'df.rating >= 4.5' } },
    { name: 'Inventory value', type: 'derive', params: { column: 'inventory_value', expression: 'df.price * df.stock' } },
    { name: 'Per category', type: 'group_by', params: { by: ['category'], aggregations: { inventory_value: 'sum', rating: 'mean' } } },
    { name: 'Largest first', type: 'sort', params: { by: ['inventory_value'], descending: true } },
    { name: 'Write summary', type: 'push_internal', params: { key: outputKey } },
  ])
}

/** A pipeline that cannot run: it reads a dataset that does not exist. */
export function brokenPipeline(name = 'E2E broken'): PipelineSpec {
  return chain(name, [
    { name: 'Read missing', type: 'fetch_internal', params: { key: 'dataset_that_does_not_exist' } },
    { name: 'Write output', type: 'push_internal', params: { key: 'never_written' } },
  ])
}
