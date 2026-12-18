import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// Public pages worth indexing. Everything behind login (/app, /billing) is excluded.
const PUBLIC_PATHS = ['/', '/faq/', '/guide']
const PRIVATE_PATHS = ['/app', '/billing']

function stripTrailingSlashes(value: string): string {
  let end = value.length
  while (end > 0 && value[end - 1] === '/') end--
  return value.slice(0, end)
}

const SEO_START = '<!--seo-public:start-->'
const SEO_END = '<!--seo-public:end-->'

// Removes html[start, end) plus the indentation before it and one newline after it.
function cutRange(html: string, start: number, end: number): string {
  while (start > 0 && (html[start - 1] === ' ' || html[start - 1] === '\t')) start--
  if (html[end] === '\n') end++
  return html.slice(0, start) + html.slice(end)
}

function stripSeoMarkers(html: string, dropPublicBlock: boolean): string {
  let out = html
  if (dropPublicBlock) {
    for (let s = out.indexOf(SEO_START); s !== -1; s = out.indexOf(SEO_START)) {
      const e = out.indexOf(SEO_END, s)
      if (e === -1) break
      out = cutRange(out, s, e + SEO_END.length)
    }
  }
  for (const marker of [SEO_START, SEO_END]) {
    for (let i = out.indexOf(marker); i !== -1; i = out.indexOf(marker)) {
      out = cutRange(out, i, i + marker.length)
    }
  }
  return out
}

function llmsTxt(siteUrl: string): string {
  return `# Tabular Hub

> Tabular Hub is a web app for building data workflows by drag and drop. Place steps on a canvas, connect them, and run them on CSV, Parquet, Arrow or JSON files: filter, derive, join, aggregate, sort and more, with no code. Runs happen in the background with live progress and a full run history. It is open source (MIT) and built on the Tabular Manner engine, which compiles a workflow into a Polars query. The official site is ${siteUrl.replace(/^https?:\/\//, '')}.

Tabular Hub works on files you upload. It is a visual workflow builder, not a database client.

## Pages

- [Home](${siteUrl}/): overview of the visual canvas and what it can do
- [FAQ](${siteUrl}/faq/): file formats, free plan, self-hosting, collaboration, how runs work

## Resources

- [Documentation](https://minh1billion.github.io/tabular-manner/): guides for the engine and workflow steps
- [Tabular Hub on GitHub](https://github.com/Minh1billion/tabular-hub): source code, self-hosting guide, issues
- [Tabular Manner on GitHub](https://github.com/Minh1billion/tabular-manner): the open-source engine
`
}

/**
 * SEO is opt-in. With VITE_SITE_URL set (the hosted service sets it to
 * https://tabular.site) the build emits canonical/Open Graph/JSON-LD tags,
 * robots.txt and sitemap.xml. Without it (the self-hosting default) the build
 * is marked noindex and robots.txt disallows everything, so private instances
 * never show up in search results.
 */
function seo(siteUrl: string): Plugin {
  const enabled = siteUrl !== ''
  return {
    name: 'tabular-seo',
    transformIndexHtml: (html) => {
      return stripSeoMarkers(html, !enabled)
        .split('__ROBOTS__')
        .join(enabled ? 'index, follow, max-image-preview:large' : 'noindex, nofollow')
        .split('__SITE_URL__')
        .join(siteUrl)
    },
    generateBundle() {
      if (!enabled) {
        this.emitFile({ type: 'asset', fileName: 'robots.txt', source: 'User-agent: *\nDisallow: /\n' })
        return
      }

      const urls = PUBLIC_PATHS.map((p) => `  <url>\n    <loc>${siteUrl}${p}</loc>\n  </url>`).join('\n')
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
      })
      this.emitFile({ type: 'asset', fileName: 'llms.txt', source: llmsTxt(siteUrl) })
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',

        source: [
          'User-agent: *',
          'Allow: /',
          ...PRIVATE_PATHS.flatMap((p) => [`Disallow: ${p}/`, `Disallow: ${p}$`]),
          '',
          `Sitemap: ${siteUrl}/sitemap.xml`,
          '',
        ].join('\n'),
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const siteUrl = stripTrailingSlashes((process.env.VITE_SITE_URL || env.VITE_SITE_URL || '').trim())

  return {
    plugins: [react(), seo(siteUrl)],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    build: {
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          faq: path.resolve(__dirname, 'faq/index.html'),
        },
      },
    },
    server: {
      host: true,
      port: 5173,
      watch: {
        usePolling: true,
      },
    },
  }
})
