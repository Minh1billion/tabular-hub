import { AlertIcon, ArrowRightIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'
import { NodeProgressState, computeNodeProgress, stackOrder } from '../lib/progress'
import { RunStreamEvent } from '../types'

interface RunEventTimelineProps {
  events: RunStreamEvent[]
  finished?: boolean
}

function NodeProgressBar({ nodeId, progress, stopped }: { nodeId: string; progress: NodeProgressState; stopped: boolean }) {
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
        <span>{nodeId}</span>
        <span>{rows}</span>
      </div>
    )
  }

  return (
    <div className="tl-prog">
      <div className="tl-prog-top">
        <span>{nodeId}</span>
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

export function RunEventTimeline({ events, finished = false }: RunEventTimelineProps) {
  const { t } = useLocale()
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
                  Node <code>{failedEvent.node_id as string}</code> ({failedEvent.node_type as string}) gặp lỗi: {failedEvent.error as string}
                </>,
                <>
                  Node <code>{failedEvent.node_id as string}</code> ({failedEvent.node_type as string}) failed: {failedEvent.error as string}
                </>,
              )}
            </span>
          ) : (
            <span>{failedEvent.error as string}</span>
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
                    <NodeProgressBar key={nodeId} nodeId={nodeId} progress={progress} stopped={finished} />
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
                  const steps = leaf.history[leaf.history.length - 1] === leaf.node_id ? leaf.history : [...leaf.history, leaf.node_id]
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
