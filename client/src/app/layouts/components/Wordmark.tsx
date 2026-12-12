import { cn } from '@/shared/lib/cn'

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('wordmark', className)}>
      Tabular<b>Hub</b>
    </span>
  )
}
