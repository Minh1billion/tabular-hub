import { useEffect } from 'react'

interface SeoOptions {
  title?: string
  noindex?: boolean
}

/**
 * Per-route document title and robots directive. Restores the previous values
 * on unmount so the landing page keeps its default metadata.
 */
export function useSeo({ title, noindex }: SeoOptions) {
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

    return () => {
      document.title = prevTitle
      if (robots) {
        if (prevRobots === null) robots.remove()
        else robots.content = prevRobots
      }
    }
  }, [title, noindex])
}
