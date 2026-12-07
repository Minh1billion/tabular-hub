import { Run } from '../types'

export function QueuePosition({ run }: { run: Pick<Run, 'status' | 'queue_position' | 'running_count'> | undefined }) {
  if (!run || run.status !== 'queued' || !run.queue_position) return null
  const running = run.running_count ?? 0
  return (
    <span className="text-[11px] text-muted">
      #{run.queue_position} in queue · {running} {running === 1 ? 'run' : 'runs'} running
    </span>
  )
}
