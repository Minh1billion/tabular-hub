import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// Public pages worth indexing. Everything behind login (/app, /billing) is excluded.
const PUBLIC_PATHS = ['/']
const PRIVATE_PATHS = ['/app', '/billing']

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
    server: {
      host: true,
      port: 5173,
      watch: {
        usePolling: true,
      },
    },
  }
})
