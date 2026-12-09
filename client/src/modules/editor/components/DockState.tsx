import { ReactNode } from 'react'
import { cn } from '@/shared/lib/cn'

interface DockStateProps {
  icon: ReactNode
  children: ReactNode
  tone?: 'ok' | 'warn'
  action?: ReactNode
}

export function DockState({ icon, children, tone, action }: DockStateProps) {
  return (
    <div className={cn('dock-state', tone)} role="status">
      <span className="dock-state-icon" aria-hidden="true">
        {icon}
      </span>
      <span>{children}</span>
      {action}
    </div>
  )
}
