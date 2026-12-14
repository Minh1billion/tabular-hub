import { useEffect } from 'react'

interface SeoOptions {
  title?: string
  noindex?: boolean
  canonicalPath?: string
}

export function useSeo({ title, noindex, canonicalPath }: SeoOptions) {
  useEffect(() => {
    const prevTitle = document.title
    if (title) document.title = title

    let robots: HTMLMetaElement | null = null
    let prevRobots: string | null = null
    if (noindex) {
      robots = document.querySelector('meta[name="robots"]')
      if (!robots) {
        robots = document.createElement('meta')
        robots.name = 'robots'
        document.head.appendChild(robots)
      } else {
        prevRobots = robots.content
      }
      robots.content = 'noindex, nofollow'
    }

    const siteUrl = ((import.meta.env.VITE_SITE_URL as string | undefined) ?? '').trim().replace(/\/+$/, '')
    let canonical: HTMLLinkElement | null = null
    let prevCanonical: string | null = null
    if (canonicalPath && siteUrl) {
      canonical = document.querySelector('link[rel="canonical"]')
      if (!canonical) {
        canonical = document.createElement('link')
        canonical.rel = 'canonical'
        document.head.appendChild(canonical)
      } else {
        prevCanonical = canonical.href
      }
      canonical.href = `${siteUrl}${canonicalPath}`
    }

    return () => {
      document.title = prevTitle
      if (robots) {
        if (prevRobots === null) robots.remove()
        else robots.content = prevRobots
      }
      if (canonical) {
        if (prevCanonical === null) canonical.remove()
        else canonical.href = prevCanonical
      }
    }
  }, [title, noindex, canonicalPath])
}
