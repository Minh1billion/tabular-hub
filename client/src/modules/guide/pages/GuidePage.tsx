import { useEffect, useMemo, useState } from 'react'
import { GridPattern } from '@/shared/components/ui/GridPattern'
import { ArrowRightIcon } from '@/shared/components/ui/icons'
import { PublicHeader } from '@/app/layouts/components/PublicHeader'
import { PublicFooter } from '@/app/layouts/components/PublicFooter'
import { IconType, SHORTCUTS } from '@/modules/editor/shortcuts'
import { useLocale } from '@/shared/hooks/useLocale'
import { useSeo } from '@/shared/hooks/useSeo'
import { cn } from '@/shared/lib/cn'
import { GuideMedia } from '../components/GuideMedia'
import { GuideShortcuts } from '../components/GuideShortcuts'
import { GuideToc, TocEntry } from '../components/GuideToc'
import { KeyAlternatives } from '../components/KeyCaps'
import { buildGuide } from '../lib/content'
import { GuideCategory, GuideMediaItem, GuideSectionData } from '../lib/types'

interface SectionHeadProps {
  title: string
  lead: string
  icon: IconType
  category: GuideCategory
}

function SectionHead({ title, lead, icon: Icon, category }: SectionHeadProps) {
  return (
    <header className="gd-head" data-cat={category}>
      <span className="cat-tile">
        <Icon />
      </span>
      <div>
        <h2>{title}</h2>
        <p>{lead}</p>
      </div>
    </header>
  )
}

function MediaGrid({ items }: { items: GuideMediaItem[] }) {
  if (items.length === 0) return null
  return (
    <div className={cn('gd-media-grid', items.length > 1 && 'multi')}>
      {items.map((item) => (
        <GuideMedia key={item.alt} item={item} />
      ))}
    </div>
  )
}

function StepSection({ data }: { data: GuideSectionData }) {
  const { isVi, t } = useLocale()
  const List = data.ordered ? 'ol' : 'ul'
  const rows = [
    ...(data.shortcuts ?? []).map((id) => {
      const shortcut = SHORTCUTS[id]
      const combos: readonly string[] = 'show' in shortcut ? shortcut.show : shortcut.combos
      return { label: isVi ? shortcut.viLabel : shortcut.label, combos }
    }),
    ...(data.keys ?? []),
  ]

  return (
    <section id={data.id} className="gd-sec">
      <SectionHead title={data.title} lead={data.lead} icon={data.icon} category={data.category} />
      <MediaGrid items={data.media} />
      <List className="gd-steps">
        {data.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </List>
      {rows.length > 0 && (
        <ul className="gd-keys">
          {rows.map((row) => (
            <li key={row.label}>
              <span>{row.label}</span>
              <KeyAlternatives combos={row.combos} />
            </li>
          ))}
        </ul>
      )}
      {data.note && (
        <aside className="gd-note">
          <strong>{t('Lưu ý', 'Note')}</strong>
          <span>{data.note}</span>
        </aside>
      )}
      {data.mobile && (
        <aside className="gd-note phone">
          <strong>{t('Trên điện thoại', 'On a phone')}</strong>
          <span>{data.mobile}</span>
        </aside>
      )}
    </section>
  )
}

export function GuidePage() {
  const { t } = useLocale()
  useSeo({ title: t('Hướng dẫn sử dụng | Tabular Hub', 'User guide | Tabular Hub') })

  const guide = useMemo(() => buildGuide(t), [t])
  const entries = useMemo<TocEntry[]>(
    () =>
      [...guide.sections, guide.shortcutsSection, guide.faqSection].map((section) => ({
        id: section.id,
        title: section.title,
        category: section.category,
      })),
    [guide],
  )
  const [activeId, setActiveId] = useState(entries[0].id)

  useEffect(() => {
    const nodes = entries.map((entry) => document.getElementById(entry.id)).filter((node): node is HTMLElement => node !== null)
    if (typeof IntersectionObserver === 'undefined' || nodes.length === 0) return
    const observer = new IntersectionObserver(
      (observed) => {
        const visible = observed.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible[0]) setActiveId(visible[0].target.id)
      },
      { rootMargin: '-20% 0px -65% 0px' },
    )
    nodes.forEach((node) => observer.observe(node))
    return () => observer.disconnect()
  }, [entries])

  return (
    <div className="hm gd">
      <PublicHeader current="guide" />

      <div className="gd-hero">
        <GridPattern cellSize={28} className="hm-mask opacity-70" />
        <div className="gd-hero-in">
          <div className="gd-hero-copy">
            <h1>{guide.hero.title}</h1>
            <p>{guide.hero.lead}</p>
            <div className="gd-hero-actions">
              <a href="#quick-start" className="btn btn-primary btn-lg">
                {t('Bắt đầu nhanh', 'Quick start')}
                <ArrowRightIcon className="w-4 h-4" />
              </a>
              <a href="#shortcuts" className="btn btn-outline btn-lg">
                {t('Phím tắt', 'Shortcuts')}
              </a>
            </div>
          </div>
          <GuideMedia item={guide.hero.media} priority />
        </div>
      </div>

      <div className="gd-body">
        <GuideToc entries={entries} activeId={activeId} />
        <main className="gd-main">
          {guide.sections.map((section) => (
            <StepSection key={section.id} data={section} />
          ))}

          <section id={guide.shortcutsSection.id} className="gd-sec">
            <SectionHead {...guide.shortcutsSection} />
            <GuideShortcuts />
          </section>

          <section id={guide.faqSection.id} className="gd-sec">
            <SectionHead {...guide.faqSection} />
            <div className="gd-faq">
              {guide.faqSection.items.map((item) => (
                <details key={item.question}>
                  <summary>{item.question}</summary>
                  <p>{item.answer}</p>
                </details>
              ))}
            </div>
          </section>
        </main>
      </div>

      <PublicFooter current="guide" />
    </div>
  )
}
