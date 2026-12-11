export type CompareOp = '>' | '>=' | '<' | '<=' | '==' | '!='

export const COMPARE_LABELS: Record<CompareOp, string> = { '>': '>', '>=': '≥', '<': '<', '<=': '≤', '==': '=', '!=': '≠' }
export const NUMBER_PATTERN = /^-?\d+(\.\d+)?$/

const SAFE_NAME = /^[A-Za-z][A-Za-z0-9_]*$/
const PYTHON_KEYWORDS = new Set([
  'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from',
  'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield',
  'None', 'True', 'False',
])
const NAME_SRC = String.raw`[A-Za-z_][A-Za-z0-9_]*`
const PL_COL_SRC = String.raw`pl\.col\(\s*"((?:[^"\\]|\\.)*)"\s*\)`

/** How a column is written in the stored formula. */
export function reference(name: string) {
  return SAFE_NAME.test(name) && !PYTHON_KEYWORDS.has(name) ? `df.${name}` : `pl.col("${name.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}")`
}

function unescape(text: string) {
  return text.replace(/\\(["'\\])/g, '$1')
}

export function toDisplay(text: string) {
  return text.replace(
    new RegExp(`${PL_COL_SRC}|pl\\.col\\(\\s*'((?:[^'\\\\]|\\\\.)*)'\\s*\\)|"(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|\\bdf\\.(${NAME_SRC})`, 'g'),
    (match, doubleQuoted, singleQuoted, bare) => {
      const name = doubleQuoted ?? singleQuoted ?? bare
      return name === undefined ? match : `[${unescape(name)}]`
    },
  )
}
