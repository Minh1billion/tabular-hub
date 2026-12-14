import { KeyboardEvent, MouseEvent } from 'react'
import { Button } from '@/shared/components/ui/Button'
import { AlertIcon, CheckIcon, PlayOutlineIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { getLocale } from '@/shared/lib/i18n'
import { cn } from '@/shared/lib/cn'
import { ErrorText } from '../lib/errors'
import { ErrorGroups, NodeIssue } from '../lib/errorGroups'
import { NodeIcon } from '../nodes/icons'
import { DockState } from './DockState'
import { nodeLabel } from '../nodes/lib/nodeMeta'

export type ValidationStatus = 'idle' | 'checking' | 'failed' | 'ready'

interface ErrorsPanelProps {
  status: ValidationStatus
  valid: boolean
  hasNodes: boolean
  groups: ErrorGroups | null
  categoryFor: (type: string) => string
  onRetry: () => void
  onFocusNode: (nodeId: string) => void
  onHoverNode: (nodeId: string | null) => void
}

function plural(count: number, word: string, viWord: string) {
  if (getLocale() === 'vi') return `${count} ${viWord}`
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

function Lines({ messages }: { messages: ErrorText[] }) {
  const { t } = useLocale()
  return (
    <div className="err-lines">
      {messages.map((message, index) => (
        <div key={index} className="err-line">
          <p>{message.summary}</p>
          {message.details && (
            <details className="err-details" onClick={(event) => event.stopPropagation()}>
              <summary>{t('Chi tiết', 'Details')}</summary>
              <pre>{message.details}</pre>
            </details>
          )}
        </div>
      ))}
    </div>
  )
}

function NodeCard({ issue, categoryFor, onFocusNode, onHoverNode }: { issue: NodeIssue } & Pick<ErrorsPanelProps, 'categoryFor' | 'onFocusNode' | 'onHoverNode'>) {
  const { t } = useLocale()
  const { node } = issue
  const kind = nodeLabel(node.type)
  const go = () => onFocusNode(node.id)

  function onCardClick(event: MouseEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest('details')) return
    go()
  }

  function onCardKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      go()
    }
  }

  return (
    <div
      className="err-card"
      role="button"
      tabIndex={0}
      aria-label={t(
        `${node.name}: ${plural(issue.messages.length, 'problem', 'vấn đề')}. Mở thiết lập`,
        `${node.name}: ${plural(issue.messages.length, 'problem', 'vấn đề')}. Open settings`,
      )}
      onClick={onCardClick}
      onKeyDown={onCardKey}
      onMouseEnter={() => onHoverNode(node.id)}
      onMouseLeave={() => onHoverNode(null)}
    >
      <div className="err-head" data-cat={categoryFor(node.type)}>
        <span className="cat-tile nt err-tile">
          <NodeIcon type={node.type} category={categoryFor(node.type)} />
        </span>
        <strong>{node.name}</strong>
        {node.name !== kind && <small>{kind}</small>}
      </div>
      <Lines messages={issue.messages} />
    </div>
  )
}

export function ErrorsPanel({ status, valid, hasNodes, groups, categoryFor, onRetry, onFocusNode, onHoverNode }: ErrorsPanelProps) {
  const { t } = useLocale()
  const hasProblems = Boolean(groups && groups.problemCount > 0)

  if (status === 'failed') {
    return (
      <DockState
        tone="warn"
        icon={<AlertIcon />}
        title={t('Kiểm tra thất bại', 'Check failed')}
        action={
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            {t('Thử lại', 'Try again')}
          </Button>
        }
      >
        {t('Không thể kiểm tra pipeline ngay lúc này.', 'We couldn’t check the pipeline just now.')}
      </DockState>
    )
  }

  if (!hasProblems) {
    if (status === 'checking') return <DockState icon={<span className="spinner sm" />} title={t('Đang kiểm tra pipeline…', 'Checking pipeline…')} />
    if (valid) {
      return (
        <DockState tone="ok" icon={<CheckIcon />} title={t('Không có lỗi', 'All clear')}>
          {t('Pipeline của bạn đã hợp lệ và sẵn sàng chạy.', 'Your pipeline has no problems.')}
        </DockState>
      )
    }
    return hasNodes ? (
      <DockState icon={<PlayOutlineIcon />} title={t('Chưa kiểm tra', 'Not checked yet')}>
        {t('Các lỗi cấu hình sẽ hiển thị tại đây trong quá trình bạn thiết kế.', 'Problems will show up here as you build.')}
      </DockState>
    ) : (
      <DockState icon={<PlayOutlineIcon />} title={t('Chưa có node để kiểm tra', 'Nothing to check yet')}>
        {t('Hãy kéo một node lên canvas, mọi lỗi cấu hình sẽ hiển thị tại đây.', 'Add a step to the canvas and problems will show up here.')}
      </DockState>
    )
  }

  const { pipeline, primary, cascaded, problemCount } = groups as ErrorGroups
  const steps = primary.length

  return (
    <div className="errs">
      <div className="errs-bar" aria-live="polite">
        <strong>
          {plural(problemCount, 'problem', 'vấn đề')}
          {steps > 0 && t(` tại ${plural(steps, 'step', 'bước')}`, ` in ${plural(steps, 'step', 'bước')}`)}
        </strong>
        {cascaded.length > 0 && <span>{t(`${plural(cascaded.length, 'more step', 'bước tiếp theo')} bị ảnh hưởng`, `${plural(cascaded.length, 'more step', 'bước')} affected`)}</span>}
        {status === 'checking' && <em>{t('Đang kiểm tra lại…', 'Re-checking…')}</em>}
      </div>

      {pipeline.length > 0 && (
        <div className="err-card static">
          <div className="err-head">
            <strong>Pipeline</strong>
          </div>
          <Lines messages={pipeline} />
        </div>
      )}

      {primary.map((issue) => (
        <NodeCard key={issue.node.id} issue={issue} categoryFor={categoryFor} onFocusNode={onFocusNode} onHoverNode={onHoverNode} />
      ))}

      {cascaded.length > 0 && (
        <details className={cn('err-cascade')}>
          <summary>
            {t(
              `Chưa thể kiểm tra ${plural(cascaded.length, 'step', 'bước')} cho đến khi sửa xong các vấn đề ở trên`,
              `${plural(cascaded.length, 'step', 'bước')} can’t be checked until the problems above are fixed`,
            )}
          </summary>
          <ul>
            {cascaded.map((issue) => (
              <li key={issue.node.id}>
                <button
                  type="button"
                  onClick={() => onFocusNode(issue.node.id)}
                  onMouseEnter={() => onHoverNode(issue.node.id)}
                  onMouseLeave={() => onHoverNode(null)}
                >
                  <b>{issue.node.name}</b>
                  <span>{t(`sau ${issue.causes.map((cause) => cause.name).join(', ')}`, `after ${issue.causes.map((cause) => cause.name).join(', ')}`)}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
