import { useRef, useState } from 'react'
import { SchemaColumn } from '../../types'
import { useLocale } from '@/shared/hooks/useLocale'
import { Node } from '../lib/formula/ast'
import { Want, firstProblem } from '../lib/formula/model'
import { FUNCTIONS, KEYWORDS, parseText, printText, textFits } from '../lib/formula/text'

interface FormulaTextProps {
  initial: string
  want: Want
  columns: SchemaColumn[]
  onDraft: (text: string) => void
  onApply: (node: Node) => void
}

const WORD_CHAR = /[\p{L}\p{N}_]/u
const WORD_START = /[\p{L}_]/u

function trailingWord(text: string): string {
  const chars = Array.from(text)
  let start = chars.length
  while (start > 0 && WORD_CHAR.test(chars[start - 1])) start--
  while (start < chars.length && !WORD_START.test(chars[start])) start++
  return chars.slice(start).join('')
}

export function FormulaText({ initial, want, columns, onDraft, onApply }: FormulaTextProps) {
  const { t } = useLocale()
  const [text, setText] = useState(initial)
  const [caret, setCaret] = useState(initial.length)
  const area = useRef<HTMLTextAreaElement>(null)
  const parsed = parseText(text)
  const word = trailingWord(text.slice(0, caret))
  const matches = (name: string) => name.toLowerCase().startsWith(word.toLowerCase()) && name !== word
  const suggestions = [
    ...columns.map((column) => column.name).filter(matches).map((name) => ({ label: name, insert: printText({ k: 'col', name }, 1) })),
    ...(word ? FUNCTIONS.filter(matches).map((name) => ({ label: `${name}()`, insert: `${name}(` })) : []),
    ...(word ? KEYWORDS.filter(matches).map((name) => ({ label: name, insert: `${name} ` })) : []),
  ].slice(0, 8)

  let error = ''
  if ('error' in parsed) {
    const { at, expected } = parsed.error
    const near = text.slice(at, at + 12) || t('cuối câu', 'the end')
    error = t(`Sai cú pháp tại “${near}”`, `Syntax error at “${near}”`) + (expected ? t(`, cần ${expected}`, `, expected ${expected}`) : '')
  } else {
    const problem = firstProblem(parsed.node, columns)
    if (problem?.kind === 'column') error = t(`Không có cột “${problem.name}”. Văn bản cần đặt trong "…"`, `No column “${problem.name}”. Put text in "…"`)
    else if (!textFits(parsed.node, want)) error = want === 'cond' ? t('Cần một điều kiện', 'A condition is needed') : t('Cấu trúc này chưa được hỗ trợ', 'This structure is not supported')
  }

  function change(next: string, at: number) {
    setText(next)
    setCaret(at)
    onDraft(next)
  }

  function insert(value: string) {
    const start = caret - word.length
    const next = text.slice(0, start) + value + text.slice(caret)
    const at = start + value.length
    change(next, at)
    requestAnimationFrame(() => area.current?.setSelectionRange(at, at))
  }

  function apply() {
    if (!error && 'node' in parsed && text !== initial) onApply(parsed.node)
  }

  return (
    <div className="fx-text">
      <textarea
        ref={area}
        value={text}
        rows={Math.max(2, text.split('\n').length)}
        cols={Math.max(36, ...text.split('\n').map((line) => line.length + 2))}
        spellCheck={false}
        aria-label={t('Công thức', 'Formula')}
        aria-invalid={Boolean(error)}
        placeholder={'revenue * 1.1\nif country = "VN" then 1.08 else 1.2'}
        onChange={(event) => change(event.target.value, event.target.selectionStart)}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        onBlur={apply}
        onKeyDown={(event) => {
          if (event.key === 'Tab' && word && suggestions[0]) {
            event.preventDefault()
            insert(suggestions[0].insert)
          } else if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            apply()
          }
        }}
      />
      <div className="fx-suggest">
        {suggestions.map((item) => (
          <button key={item.label} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => insert(item.insert)}>
            {item.label}
          </button>
        ))}
      </div>
      <code className="fx-help">{'+ - * / %   = != > >= < <=   and or not   if … then … else …   sum()   [my column]   "text"'}</code>
      {error && <p className="expr-note warn">{error}</p>}
    </div>
  )
}
