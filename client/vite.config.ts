import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// Public pages worth indexing. Everything behind login (/app, /billing) is excluded.
const PUBLIC_PATHS = ['/', '/faq/']
const PRIVATE_PATHS = ['/app', '/billing']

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
      if (!enabled) html = html.replace(/[ \t]*<!--seo-public:start-->[\s\S]*?<!--seo-public:end-->\n?/g, '')
      html = html.replace(/[ \t]*<!--seo-public:(start|end)-->\n?/g, '')
      return html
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
      const lastmod = new Date().toISOString().slice(0, 10)
      const urls = PUBLIC_PATHS.map(
        (p) => `  <url>\n    <loc>${siteUrl}${p}</loc>\n    <lastmod>${lastmod}</lastmod>\n  </url>`,
      ).join('\n')
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
      })
      this.emitFile({ type: 'asset', fileName: 'llms.txt', source: llmsTxt(siteUrl) })
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: ['User-agent: *', 'Allow: /', ...PRIVATE_PATHS.map((p) => `Disallow: ${p}`), '', `Sitemap: ${siteUrl}/sitemap.xml`, ''].join('\n'),
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const siteUrl = (process.env.VITE_SITE_URL || env.VITE_SITE_URL || '').trim().replace(/\/+$/, '')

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
