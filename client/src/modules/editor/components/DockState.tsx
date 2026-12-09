import { ReactNode } from 'react'
import { cn } from '@/shared/lib/cn'

interface DockStateProps {
  icon: ReactNode
  title: ReactNode
  children?: ReactNode
  tone?: 'ok' | 'warn'
  action?: ReactNode
}

export function DockState({ icon, title, children, tone, action }: DockStateProps) {
  return (
    <div className={cn('dock-state', tone)} role="status">
      <span className="dock-state-icon" aria-hidden="true">
        {icon}
      </span>
      <strong className="dock-state-title">{title}</strong>
      {children && <p className="dock-state-text">{children}</p>}
      {action && <div className="dock-state-action">{action}</div>}
    </div>
  )
}
