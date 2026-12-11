import { CompareOp } from '../expression'

export type BinOp = '+' | '-' | '*' | '/' | '%'
export type AggFn = 'mean' | 'sum' | 'min' | 'max' | 'median' | 'std' | 'count' | 'len' | 'first' | 'last'

export interface Branch {
  cond: Node
  then: Node
}

export type Node =
  | { k: 'empty' }
  | { k: 'col'; name: string }
  | { k: 'num'; value: string }
  | { k: 'str'; value: string }
  | { k: 'bool'; value: boolean }
  | { k: 'null' }
  | { k: 'neg'; arg: Node }
  | { k: 'not'; arg: Node }
  | { k: 'bin'; op: BinOp; left: Node; right: Node }
  | { k: 'cmp'; ops: CompareOp[]; operands: Node[] }
  | { k: 'logic'; op: 'and' | 'or'; args: Node[] }
  | { k: 'agg'; fn: AggFn; arg: Node }
  | { k: 'when'; branches: Branch[]; pending: Node | null; otherwise: Node | null }

export type Kind = Node['k']

export const ATOM = 8

export function precedence(node: Node): number {
  switch (node.k) {
    case 'when':
      return 0
    case 'logic':
      return node.op === 'or' ? 1 : 2
    case 'not':
      return 3
    case 'cmp':
      return 4
    case 'bin':
      return node.op === '+' || node.op === '-' ? 5 : 6
    case 'neg':
      return 7
    default:
      return ATOM
  }
}

export function children(node: Node): Node[] {
  switch (node.k) {
    case 'neg':
    case 'not':
    case 'agg':
      return [node.arg]
    case 'bin':
      return [node.left, node.right]
    case 'cmp':
      return node.operands
    case 'logic':
      return node.args
    case 'when':
      return [...node.branches.flatMap((branch) => [branch.cond, branch.then]), ...(node.otherwise ? [node.otherwise] : [])]
    default:
      return []
  }
}

export function anyNode(node: Node, test: (item: Node) => boolean): boolean {
  return test(node) || children(node).some((child) => anyNode(child, test))
}
