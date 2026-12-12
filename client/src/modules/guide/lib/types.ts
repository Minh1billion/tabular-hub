import { IconType, ShortcutId } from '@/modules/editor/shortcuts'

export type MediaKind = 'gif' | 'video' | 'image'

export interface GuideMediaItem {
  kind: MediaKind
  alt: string
  caption: string
  src?: string
  poster?: string
}

export interface GuideKeyRow {
  label: string
  combos: string[]
}

export type GuideCategory = 'IO' | 'Transform' | 'Merge' | 'Custom'

export interface GuideSectionData {
  id: string
  title: string
  lead: string
  icon: IconType
  category: GuideCategory
  media: GuideMediaItem[]
  steps: string[]
  ordered?: boolean
  shortcuts?: ShortcutId[]
  keys?: GuideKeyRow[]
  note?: string
  mobile?: string
}

export interface GuideFaqItem {
  question: string
  answer: string
}

export interface GuideContent {
  hero: { title: string; lead: string; media: GuideMediaItem }
  sections: GuideSectionData[]
  shortcutsSection: { id: string; title: string; lead: string; icon: IconType; category: GuideCategory }
  faqSection: { id: string; title: string; lead: string; icon: IconType; category: GuideCategory; items: GuideFaqItem[] }
}
