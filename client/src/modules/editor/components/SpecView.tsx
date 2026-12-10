import { ChangeEvent, ReactNode, memo, useMemo, useRef, useState } from 'react'
import { Button } from '@/shared/components/ui/Button'
import { CheckIcon, CopyIcon, UploadIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { parseImportedSpec } from '../lib/parseSpec'
import { GraphSpec } from '../types'

const TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g

function highlight(line: string) {
  const out: ReactNode[] = []
  let last = 0
  let index = 0
  for (const match of line.matchAll(TOKEN)) {
    const start = match.index ?? 0
    if (start > last) out.push(<span key={index++} className="tk-p">{line.slice(last, start)}</span>)
    const [text, str, colon, word] = match
    if (str) {
      out.push(<span key={index++} className={colon ? 'tk-k' : 'tk-s'}>{str}</span>)
      if (colon) out.push(<span key={index++} className="tk-p">{colon}</span>)
    } else {
      out.push(<span key={index++} className={word ? 'tk-b' : 'tk-n'}>{text}</span>)
    }
    last = start + text.length
  }
  if (last < line.length) out.push(<span key={index} className="tk-p">{line.slice(last)}</span>)
  return out
}

interface SpecViewProps {
  spec: GraphSpec
  onImport?: (spec: GraphSpec) => void
  readOnly?: boolean
}

export const SpecView = memo(function SpecView({ spec, onImport, readOnly = false }: SpecViewProps) {
  const { t } = useLocale()
  const [copied, setCopied] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const json = useMemo(() => JSON.stringify(spec, null, 2), [spec])
  const lines = useMemo(() => json.split('\n'), [json])

  async function copy() {
    try {
      await navigator.clipboard.writeText(json)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      return
    }
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !onImport) return
    try {
      onImport(parseImportedSpec(await file.text(), spec.name))
      setImportError(null)
    } catch (error) {
      setImportError(error instanceof Error ? error.message : t('Không thể nhập file này', 'Could not import this file'))
    }
  }

  return (
    <div>
      <div className="spec-head">
        <span>
          {t(
            `${spec.nodes.length} node · ${spec.connections.length} kết nối · ${lines.length} dòng`,
            `${spec.nodes.length} nodes · ${spec.connections.length} connections · ${lines.length} lines`,
          )}
        </span>
        {importError && (
          <span className="spec-err" role="alert">
            {importError}
          </span>
        )}
        <span className="grow" />
        {onImport && (
          <>
            <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={importFile} />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={readOnly}
              title={
                readOnly
                  ? t('Quyền chỉ xem', 'View-only access')
                  : t('Thay thế pipeline bằng file JSON spec (nhấn Ctrl+Z để hoàn tác)', 'Replace the pipeline with a JSON spec (Ctrl+Z to undo)')
              }
              onClick={() => fileRef.current?.click()}
            >
              <UploadIcon className="w-3.5 h-3.5" />
              {t('Nhập JSON', 'Import')}
            </Button>
          </>
        )}
        <Button type="button" variant="outline" size="sm" onClick={copy}>
          {copied ? <CheckIcon className="w-3.5 h-3.5" /> : <CopyIcon className="w-3.5 h-3.5" />}
          {copied ? t('Đã sao chép', 'Copied') : t('Sao chép', 'Copy')}
        </Button>
      </div>
      <pre className="spec-code">
        {lines.map((line, i) => (
          <div key={i} className="spec-line">
            <span className="spec-ln">{i + 1}</span>
            <span className="spec-tx">{highlight(line)}</span>
          </div>
        ))}
      </pre>
    </div>
  )
})
