import { Link } from 'react-router-dom'
import { AlertIcon, ArrowRightIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'
import { NodeProgressState, computeNodeProgress, stackOrder } from '../lib/progress'
import { nodeLabel } from '@/modules/editor/nodes/lib/nodeMeta'
import { RunNode, RunStreamEvent } from '../types'

interface RunEventTimelineProps {
  events: RunStreamEvent[]
  nodes?: RunNode[]
  finished?: boolean
  canUpgrade?: boolean
}

function nodeNamer(nodes: RunNode[]) {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const name = (id: string) => {
    const node = byId.get(id)
    return node ? node.name.trim() || nodeLabel(node.type) : id
  }
  const isSink = (id: string) => byId.get(id)?.type.startsWith('push_') ?? false
  return { name, isSink }
}

function NodeProgressBar({ nodeId, label, progress, stopped }: { nodeId: string; label: string; progress: NodeProgressState; stopped: boolean }) {
  const { t, dateLocale } = useLocale()
  const completed = progress.status === 'completed'
  const percent = completed
    ? 100
    : progress.processed != null && progress.total
      ? Math.min(100, Math.round((progress.processed / progress.total) * 100))
      : null
  const rows = progress.processed != null ? t(`${progress.processed.toLocaleString(dateLocale)} dòng`, `${progress.processed.toLocaleString(dateLocale)} rows`) : null

  if (stopped && completed) {
    return (
      <div className="tl-row">
        <span title={nodeId}>{label}</span>
        <span>{rows}</span>
      </div>
    )
  }

  return (
    <div className="tl-prog">
      <div className="tl-prog-top">
        <span title={nodeId}>{label}</span>
        <span>{[rows, percent != null ? `${percent}%` : null].filter(Boolean).join(' · ')}</span>
      </div>
      {percent != null ? (
        <div className={completed || stopped ? 'bar' : 'bar live'}>
          <i style={{ width: `${percent}%` }} />
        </div>
      ) : (
        <div className={stopped ? 'bar' : 'bar indet'}>
          <i />
        </div>
      )}
    </div>
  )
}

export function RunEventTimeline({ events, nodes = [], finished = false, canUpgrade = false }: RunEventTimelineProps) {
  const { t } = useLocale()
  const { name: nameOf, isSink } = nodeNamer(nodes)
  const failedEvent = events.find((event) => event.event === 'failed')
  const completedEvent = events.find((event) => event.event === 'completed')
  const leaves = (completedEvent?.data?.leaves as Array<{ node_id: string; columns: string[]; history: string[] }>) ?? []

  const trackedNodes = stackOrder(computeNodeProgress(events, finished))
  const hasResults = trackedNodes.length > 0 || leaves.length > 0

  return (
    <div className="tl-wrap">
      {failedEvent && (
        <div className="tl-fail">
          <AlertIcon />
          {failedEvent.node_id ? (
            <span>
              {t(
                <>
                  Node <code>{nameOf(failedEvent.node_id as string)}</code> ({failedEvent.node_type as string}) gặp lỗi: {failedEvent.error as string}
                </>,
                <>
                  Node <code>{nameOf(failedEvent.node_id as string)}</code> ({failedEvent.node_type as string}) failed: {failedEvent.error as string}
                </>,
              )}
            </span>
          ) : (
            <span>{failedEvent.error as string}</span>
          )}
          {canUpgrade && String(failedEvent.error).includes('upgrade your plan') && (
            <Link to="/billing" className="btn btn-outline btn-sm tl-upgrade">
              Upgrade
            </Link>
          )}
        </div>
      )}

      {hasResults && (
        <div className="tl-cols">
          {trackedNodes.length > 0 && (
            <div className="tl-col">
              <span className="kicker">{finished ? 'Nodes' : t('Đang thực thi', 'In progress')}</span>
              <div className="tl-scroll thin-scrollbar">
                <div className={cn('tl-nodes', finished && 'done')}>
                  {trackedNodes.map(([nodeId, progress]) => (
                    <NodeProgressBar key={nodeId} nodeId={nodeId} label={nameOf(nodeId)} progress={progress} stopped={finished} />
                  ))}
                </div>
              </div>
            </div>
          )}

          {leaves.length > 0 && (
            <div className="tl-col">
              <span className="kicker">{t(`Đường đi · đã thực thi ${leaves.length}`, `Paths · ${leaves.length} executed`)}</span>
              <div className="tl-scroll thin-scrollbar">
                {leaves.map((leaf) => {
                  const leafName = nameOf(leaf.node_id)
                  const steps = !isSink(leaf.node_id) && leaf.history[leaf.history.length - 1] === leafName ? leaf.history : [...leaf.history, leafName]
                  return (
                    <div key={leaf.node_id} className="tl-leaf">
                      <div className="tl-chips">
                        {steps.map((step, index) => (
                          <span key={`${step}-${index}`} className="tl-hop">
                            <span className={index === steps.length - 1 ? 'hop end' : 'hop'}>{step}</span>
                            {index < steps.length - 1 && <ArrowRightIcon />}
                          </span>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
