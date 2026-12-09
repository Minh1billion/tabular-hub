import { ReactNode } from 'react'

const TOKEN = /(\[[^\]]*\])|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\b(and|or|not)\b|([A-Za-z_]\w*(?=\())|(\b\d+(?:\.\d+)?\b)|(>=|<=|==|!=|[+\-*/%<>])/g
const KINDS = ['str', 'kw', 'fn', 'num', 'op']

export function ExpressionCode({ text, columns }: { text: string; columns: string[] }) {
  const known = new Set(columns)
  const out: ReactNode[] = []
  let last = 0

  for (const match of text.matchAll(TOKEN)) {
    const start = match.index ?? 0
    const [value, column] = match
    if (start > last) out.push(text.slice(last, start))
    if (column) {
      const name = column.slice(1, -1)
      out.push(
        <span key={start} className={known.size === 0 || known.has(name) ? 'hx-col' : 'hx-col bad'}>
          <span className="hx-br">[</span>
          {name}
          <span className="hx-br">]</span>
        </span>,
      )
    } else {
      out.push(
        <span key={start} className={`hx-${KINDS[match.slice(2).findIndex(Boolean)]}`}>
          {value}
        </span>,
      )
    }
    last = start + value.length
  }
  out.push(text.slice(last))

  return <>{out}</>
}
