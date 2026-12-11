import { Node, children } from './ast'
import { EMPTY } from './model'

export function getAt(root: Node, path: number[]): Node | undefined {
  return path.reduce<Node | undefined>((node, index) => node && children(node)[index], root)
}

export function withChild(node: Node, index: number, child: Node): Node {
  const swap = (items: Node[]) => items.map((item, i) => (i === index ? child : item))
  switch (node.k) {
    case 'bin':
      return index === 0 ? { ...node, left: child } : { ...node, right: child }
    case 'cmp':
      return { ...node, operands: swap(node.operands) }
    case 'logic':
      return { ...node, args: swap(node.args) }
    case 'neg':
    case 'not':
    case 'agg':
      return { ...node, arg: child }
    case 'when': {
      if (index >= node.branches.length * 2) return { ...node, otherwise: child }
      const key = index % 2 === 0 ? 'cond' : 'then'
      return { ...node, branches: node.branches.map((branch, i) => (i === Math.floor(index / 2) ? { ...branch, [key]: child } : branch)) }
    }
    default:
      return node
  }
}

export function setAt(root: Node, path: number[], next: Node): Node {
  if (path.length === 0) return next
  const [index, ...rest] = path
  return withChild(root, index, setAt(children(root)[index], rest, next))
}

export function removeAt(root: Node, path: number[]): Node {
  const parentPath = path.slice(0, -1)
  const index = path[path.length - 1]
  const parent = path.length > 0 ? getAt(root, parentPath) : undefined
  if (parent?.k === 'bin') return setAt(root, parentPath, children(parent)[1 - index])
  if (parent?.k === 'logic' && parent.args.length > 1) return setAt(root, parentPath, { ...parent, args: parent.args.filter((_, i) => i !== index) })
  return setAt(root, path, EMPTY)
}

export function expectsCondition(root: Node, path: number[], rootIsCondition: boolean) {
  if (path.length === 0) return rootIsCondition
  const parent = getAt(root, path.slice(0, -1))
  const index = path[path.length - 1]
  return parent?.k === 'logic' || parent?.k === 'not' || (parent?.k === 'when' && index < parent.branches.length * 2 && index % 2 === 0)
}
