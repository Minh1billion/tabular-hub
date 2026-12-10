import { cn } from '@/shared/lib/cn'

interface SegmentedProps<T extends string> {
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
  className?: string
  disabled?: boolean
}

export function Segmented<T extends string>({ value, options, onChange, className, disabled }: SegmentedProps<T>) {
  return (
    <div className={cn('segmented', className)} role="tablist">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={o.value === value} className={o.value === value ? 'on' : undefined} disabled={disabled} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
