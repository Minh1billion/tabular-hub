import { ReactNode } from 'react'
import { cn } from '@/shared/lib/cn'
import { ThemePreference } from '@/shared/lib/theme'
import { useTheme } from '@/shared/hooks/useTheme'

const ICON_PROPS = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

const OPTIONS: { value: ThemePreference; label: string; icon: ReactNode }[] = [
  {
    value: 'light',
    label: 'Light',
    icon: (
      <svg {...ICON_PROPS}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    ),
  },
  {
    value: 'dark',
    label: 'Dark',
    icon: (
      <svg {...ICON_PROPS}>
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
      </svg>
    ),
  },
  {
    value: 'system',
    label: 'System',
    icon: (
      <svg {...ICON_PROPS}>
        <rect x="3" y="4" width="18" height="12" rx="2" />
        <path d="M8 20h8M12 16v4" />
      </svg>
    ),
  },
]

interface ThemeToggleProps {
  compact?: boolean
  className?: string
}

export function ThemeToggle({ compact = false, className }: ThemeToggleProps) {
  const { preference, setPreference } = useTheme()

  if (compact) {
    const index = OPTIONS.findIndex((option) => option.value === preference)
    const current = OPTIONS[index] ?? OPTIONS[0]
    const next = OPTIONS[(index + 1) % OPTIONS.length]
    return (
      <div className={cn('segmented theme-seg', className)}>
        <button type="button" className="on" aria-label={`Theme: ${current.label}. Switch to ${next.label}`} onClick={() => setPreference(next.value)}>
          {current.icon}
        </button>
      </div>
    )
  }

  return (
    <div className={cn('segmented theme-seg', className)} role="radiogroup" aria-label="Theme">
      {OPTIONS.map(({ value, label, icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={preference === value}
          aria-label={label}
          title={label}
          className={cn(preference === value && 'on')}
          onClick={() => setPreference(value)}
        >
          {icon}
        </button>
      ))}
    </div>
  )
}
