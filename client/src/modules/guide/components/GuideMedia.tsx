import { useState } from 'react'
import { cn } from '@/shared/lib/cn'
import { useLocale } from '@/shared/hooks/useLocale'
import { PlayIcon } from '@/shared/components/ui/icons'
import { GuideMediaItem, MediaKind } from '../lib/types'

const KIND_LABEL: Record<MediaKind, { vi: string; en: string }> = {
  gif: { vi: 'GIF', en: 'GIF' },
  video: { vi: 'Video', en: 'Video' },
  image: { vi: 'Ảnh', en: 'Image' },
}

interface GuideMediaProps {
  item: GuideMediaItem
  priority?: boolean
}

export function GuideMedia({ item, priority = false }: GuideMediaProps) {
  const { isVi, t } = useLocale()
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const ready = Boolean(item.src) && !failed
  const label = isVi ? KIND_LABEL[item.kind].vi : KIND_LABEL[item.kind].en

  return (
    <figure className="gd-media">
      <div
        className={cn('gd-frame', (!ready || !loaded) && 'skeleton')}
        role={ready ? undefined : 'img'}
        aria-label={ready ? undefined : t(`${item.alt} (chưa có minh họa)`, `${item.alt} (preview not available yet)`)}
      >
        {ready && item.kind === 'video' && (
          <video
            className={cn('gd-asset', loaded && 'on')}
            src={item.src}
            poster={item.poster}
            autoPlay
            loop
            muted
            playsInline
            preload={priority ? 'auto' : 'metadata'}
            aria-label={item.alt}
            onLoadedData={() => setLoaded(true)}
            onError={() => setFailed(true)}
          />
        )}
        {ready && item.kind !== 'video' && (
          <img
            className={cn('gd-asset', loaded && 'on')}
            src={item.src}
            alt={item.alt}
            loading={priority ? 'eager' : 'lazy'}
            decoding="async"
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
          />
        )}
        {!ready && item.kind !== 'image' && (
          <span className="gd-play" aria-hidden="true">
            <PlayIcon />
          </span>
        )}
        <span className="badge badge-personal gd-kind">{label}</span>
      </div>
      <figcaption>{item.caption}</figcaption>
    </figure>
  )
}
