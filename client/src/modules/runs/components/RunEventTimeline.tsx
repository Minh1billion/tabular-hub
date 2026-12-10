import { AlertIcon, ArrowRightIcon } from '@/shared/components/ui/icons'
import { useLocale } from '@/shared/hooks/useLocale'
import { NodeProgressState, computeNodeProgress, stackOrder } from '../lib/progress'
import { RunStreamEvent } from '../types'

interface RunEventTimelineProps {
  events: RunStreamEvent[]
  finished?: boolean
}

function kindOf(name: string) {
  if (name === 'failed' || name === 'cancelled' || name === 'node_failed') return 'bad'
  if (name === 'completed' || name === 'node_completed') return 'ok'
  if (name.endsWith('started') || name === 'queued' || name === 'running') return 'run'
  return 'n'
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
  const visibleEvents = events.filter((event) => event.event !== 'node_progress').reverse()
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

      <div className={hasResults ? 'tl-cols' : undefined}>
        {hasResults && (
          <div className="tl-col">
            {trackedNodes.length > 0 && (
              <div className="tl-sec">
                <span className="kicker">{finished ? 'Nodes' : t('Đang thực thi', 'In progress')}</span>
                {trackedNodes.map(([nodeId, progress]) => (
                  <NodeProgressBar key={nodeId} nodeId={nodeId} progress={progress} stopped={finished} />
                ))}
              </div>
            )}

            {leaves.length > 0 && (
              <div className="tl-sec">
                <span className="kicker">{t('Đầu ra', 'Output')}</span>
                {leaves.map((leaf) => (
                  <div key={leaf.node_id} className="tl-leaf">
                    <b>{leaf.node_id}</b>
                    <div className="row">
                      <span>{t('Các cột', 'Columns')}</span>
                      <div className="tl-chips">
                        {leaf.columns.map((column) => (
                          <em key={column}>{column}</em>
                        ))}
                      </div>
                    </div>
                    <div className="row">
                      <span>{t('Lộ trình', 'History')}</span>
                      <div className="tl-chips">
                        {leaf.history.map((step, index) => (
                          <span key={`${step}-${index}`} className="tl-chips">
                            {index > 0 && <ArrowRightIcon />}
                            <span className="hop">{step}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="tl-sec">
          <span className="kicker">{t('Sự kiện', 'Events')}</span>
          {visibleEvents.length === 0 ? (
            <span className="tl-none">{t('Chưa có sự kiện nào.', 'No events yet.')}</span>
          ) : (
            <ul className="tl">
              {visibleEvents.map((event, index) => (
                <li key={visibleEvents.length - index} data-k={kindOf(event.event)}>
                  <b>{event.event}</b>
                  {typeof event.node_id === 'string' && <span className="node">{event.node_id}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
