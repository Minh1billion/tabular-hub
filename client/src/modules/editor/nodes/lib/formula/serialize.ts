import { NUMBER_PATTERN, reference } from '../expression'
import { ATOM, Node, anyNode, precedence } from './ast'

function quote(raw: string) {
  return `"${raw.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

function operand(node: Node, parent: number, strict: boolean): string | null {
  const text = emit(node, false)
  if (text === null) return null
  const child = precedence(node)
  return child < parent || (strict && child === parent) ? `(${text})` : text
}

function all(parts: (string | null)[]): string[] | null {
  return parts.every((part): part is string => part !== null) ? parts : null
}

/** `literal` marks a slot where polars would read a bare string as a column name. */
function emit(node: Node, literal: boolean): string | null {
  switch (node.k) {
    case 'empty':
      return null
    case 'col':
      return node.name === '' ? null : reference(node.name)
    case 'num':
      return NUMBER_PATTERN.test(node.value.trim()) ? node.value.trim() : null
    case 'str':
      return literal ? `pl.lit(${quote(node.value)})` : quote(node.value)
    case 'bool':
      return node.value ? 'True' : 'False'
    case 'null':
      return 'None'
    case 'neg': {
      const arg = operand(node.arg, ATOM, false)
      return arg === null ? null : `-${arg}`
    }
    case 'not': {
      const arg = operand(node.arg, ATOM, false)
      return arg === null ? null : `not ${arg}`
    }
    case 'bin': {
      const parent = precedence(node)
      const parts = all([operand(node.left, parent, false), operand(node.right, parent, true)])
      return parts && `${parts[0]} ${node.op} ${parts[1]}`
    }
    case 'cmp': {
      const parent = precedence(node)
      const parts = all(node.operands.map((item) => operand(item, parent, true)))
      return parts && parts.map((text, index) => (index === 0 ? text : `${node.ops[index - 1]} ${text}`)).join(' ')
    }
    case 'logic': {
      if (node.args.length === 0) return null
      const parent = precedence(node)
      const parts = all(node.args.map((item, index) => operand(item, parent, index > 0)))
      return parts && (parts.length === 1 ? parts[0] : parts.join(` ${node.op} `))
    }
    case 'agg': {
      const arg = operand(node.arg, ATOM, false)
      return arg === null ? null : `${arg}.${node.fn}()`
    }
    case 'when': {
      if (node.branches.length === 0) return null
      let out = ''
      for (const [index, branch] of node.branches.entries()) {
        const cond = emit(branch.cond, false)
        const then = emit(branch.then, true)
        if (cond === null || then === null) return null
        out += `${index === 0 ? 'pl' : ''}.when(${cond}).then(${then})`
      }
      if (node.otherwise) {
        const otherwise = emit(node.otherwise, true)
        if (otherwise === null) return null
        out += `.otherwise(${otherwise})`
      }
      return out
    }
  }
}

/** The engine string for a finished tree, or null while any slot is still empty or invalid. */
export function toEngine(root: Node): string | null {
  const text = emit(root, false)
  if (text === null) return null
  // The engine requires a polars expression; a formula with no column or branch is plain Python.
  const isExpr = anyNode(root, (item) => item.k === 'col' || item.k === 'when')
  return isExpr ? text : `pl.lit(${text})`
}
