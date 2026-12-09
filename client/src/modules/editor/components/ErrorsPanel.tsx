import { KeyboardEvent, MouseEvent } from 'react'
import { Button } from '@/shared/components/ui/Button'
import { AlertIcon, CheckIcon, PlayIcon } from '@/shared/components/ui/icons'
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

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

function Lines({ messages }: { messages: ErrorText[] }) {
  return (
    <div className="err-lines">
      {messages.map((message, index) => (
        <div key={index} className="err-line">
          <p>{message.summary}</p>
          {message.details && (
            <details className="err-details" onClick={(event) => event.stopPropagation()}>
              <summary>Details</summary>
              <pre>{message.details}</pre>
            </details>
          )}
        </div>
      ))}
    </div>
  )
}

function NodeCard({ issue, categoryFor, onFocusNode, onHoverNode }: { issue: NodeIssue } & Pick<ErrorsPanelProps, 'categoryFor' | 'onFocusNode' | 'onHoverNode'>) {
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
      aria-label={`${node.name}: ${plural(issue.messages.length, 'problem')}. Open settings`}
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
  const hasProblems = Boolean(groups && groups.problemCount > 0)

  if (status === 'failed') {
    return (
      <DockState
        tone="warn"
        icon={<AlertIcon />}
        action={
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        }
      >
        We couldn’t check the pipeline just now.
      </DockState>
    )
  }

  if (!hasProblems) {
    if (status === 'checking') return <DockState icon={<span className="spinner sm" />}>Checking pipeline…</DockState>
    if (valid) {
      return (
        <DockState
          tone="ok"
          icon={<CheckIcon />}
          action={
            <Button type="button" size="sm" onClick={onRetry}>
              <CheckIcon className="w-3.5 h-3.5" />
              Check problems
            </Button>
          }
        >
          No problems found.
        </DockState>
      )
    }
    if (!hasNodes) return <DockState icon={<PlayIcon />}>Add a step to start checking your pipeline.</DockState>
    return (
      <DockState
        icon={<PlayIcon />}
        action={
          <Button type="button" size="sm" onClick={onRetry}>
            <CheckIcon className="w-3.5 h-3.5" />
            Check problems
          </Button>
        }
      >
        Not checked yet.
      </DockState>
    )
  }

  const { pipeline, primary, cascaded, problemCount } = groups as ErrorGroups
  const steps = primary.length

  return (
    <div className="errs">
      <div className="errs-bar" aria-live="polite">
        <strong>
          {plural(problemCount, 'problem')}
          {steps > 0 && ` in ${plural(steps, 'step')}`}
        </strong>
        {cascaded.length > 0 && <span>{plural(cascaded.length, 'more step')} affected</span>}
        {status === 'checking' && <em>Re-checking…</em>}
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
            {plural(cascaded.length, 'step')} can’t be checked until the problems above are fixed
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
                  <span>after {issue.causes.map((cause) => cause.name).join(', ')}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
