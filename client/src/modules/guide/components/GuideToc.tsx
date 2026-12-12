import { cn } from '@/shared/lib/cn'
import { useLocale } from '@/shared/hooks/useLocale'
import { GuideCategory } from '../lib/types'

export interface TocEntry {
  id: string
  title: string
  category: GuideCategory
}

interface GuideTocProps {
  entries: TocEntry[]
  activeId: string
}

export function GuideToc({ entries, activeId }: GuideTocProps) {
  const { t } = useLocale()

  return (
    <nav className="gd-toc" aria-label={t('Mục lục', 'Contents')}>
      <ul>
        {entries.map((entry) => (
          <li key={entry.id}>
            <a href={`#${entry.id}`} data-cat={entry.category} className={cn(activeId === entry.id && 'on')} aria-current={activeId === entry.id ? 'true' : undefined}>
              <i aria-hidden="true" />
              {entry.title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
