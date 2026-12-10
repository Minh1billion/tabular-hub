import { Badge } from '@/shared/components/ui/Badge'
import { useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'

const TONE: Record<string, 'success' | 'error' | 'pending'> = {
  completed: 'success',
  failed: 'error',
  cancelled: 'error',
  cancelling: 'pending',
  running: 'pending',
  queued: 'pending',
  pending_upload: 'pending',
}

const VI_STATUS: Record<string, string> = {
  completed: 'hoàn tất',
  failed: 'thất bại',
  cancelled: 'đã hủy',
  cancelling: 'đang hủy',
  running: 'đang chạy',
  queued: 'chờ chạy',
  pending_upload: 'đang tải lên',
}

const LIVE = ['running', 'queued', 'cancelling', 'pending_upload']

export function RunBadge({ status }: { status: string }) {
  const { isVi } = useLocale()
  const label = isVi ? (VI_STATUS[status] ?? status) : status
  return (
    <Badge tone={TONE[status] ?? 'pending'}>
      <i className={cn('bdot', LIVE.includes(status) && 'live')} />
      {label}
    </Badge>
  )
}
