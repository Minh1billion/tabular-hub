import { PropsWithChildren, ReactNode, useEffect } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import logo from '@/assets/logo.svg'
import { Brand } from '@/app/layouts/components/Brand'
import { GridPattern } from '@/shared/components/ui/GridPattern'
import { NodeOverlay } from '@/shared/components/ui/NodeOverlay'
import { Badge } from '@/shared/components/ui/Badge'
import { LanguageToggle } from '@/shared/components/ui/LanguageToggle'
import { ThemeToggle } from '@/shared/components/ui/ThemeToggle'
import { ArrowRightIcon, BookIcon, GitHubIcon, GridIcon } from '@/shared/components/ui/icons'
import { useCurrentUser } from '@/modules/auth/hooks'
import { useLoginModal } from '@/modules/auth/components/LoginModal'
import { consumeLoginIntent } from '@/modules/auth/login-intent'
import { UserMenu } from '@/app/layouts/components/UserMenu'
import { TechIcon } from './tech-icons'
import { PipelineCarousel } from './PipelineCarousel'
import { useIsMobile } from '@/shared/hooks/useIsMobile'
import { useLocale } from '@/shared/hooks/useLocale'
import { useReveal } from '@/shared/hooks/useReveal'
import { useSeo } from '@/shared/hooks/useSeo'
import { cn } from '@/shared/lib/cn'

const ENGINE_REPO_URL = 'https://github.com/Minh1billion/tabular-manner'
const HUB_REPO_URL = 'https://github.com/Minh1billion/tabular-hub'
const DOCS_URL = 'https://minh1billion.github.io/tabular-manner/'
const SELF_HOST_URL = `${HUB_REPO_URL}/blob/main/docs/self-hosting.md`

function Section({ className, children }: PropsWithChildren<{ className?: string }>) {
  const ref = useReveal<HTMLElement>()
  return (
    <section ref={ref} className={cn('hm-sec reveal', className)}>
      {children}
    </section>
  )
}

function Step({ index, title, description }: { index: string; title: string; description: string }) {
  return (
    <div className="hm-step">
      <span className="hm-step-n">{index}</span>
      <div>
        <h3>{title}</h3>
        <p>{description}</p>
      </div>
    </div>
  )
}

function Feature({ category, icon, title, description }: { category: string; icon: ReactNode; title: string; description: string }) {
  return (
    <div className="hm-feat">
      <span className="cat-tile" data-cat={category}>
        {icon}
      </span>
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
  )
}

function Option({
  eyebrow,
  title,
  description,
  tags,
  icon,
  actions,
}: {
  eyebrow: string
  title: string
  description: string
  tags: string[]
  icon: ReactNode
  actions: ReactNode
}) {
  return (
    <div className="hm-repo">
      <div className="hm-repo-top">
        <div>
          <div className="hm-repo-path">{eyebrow}</div>
          <h3>{title}</h3>
        </div>
        <span className="hm-repo-ico">{icon}</span>
      </div>
      <p>{description}</p>
      <div className="hm-repo-tags">
        {tags.map((tag) => (
          <Badge key={tag} tone="personal">
            {tag}
          </Badge>
        ))}
      </div>
      <div className="hm-repo-actions">{actions}</div>
    </div>
  )
}

const FEATURE_ICON = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

function EntryAction({ size, label }: { size: 'md' | 'lg'; label: string }) {
  const { t } = useLocale()
  const { data: user } = useCurrentUser({ silent: true })
  const { open } = useLoginModal()
  const cls = `btn btn-primary btn-${size}`

  if (user) {
    return (
      <Link to="/app" className={cls}>
        {t('Mở Workspaces', 'Open workspaces')}
        <ArrowRightIcon className="w-4 h-4" />
      </Link>
    )
  }

  return (
    <button type="button" className={cls} onClick={open}>
      {label}
      <ArrowRightIcon className="w-4 h-4" />
    </button>
  )
}

export function HomePage() {
  const navigate = useNavigate()
  const location = useLocation()
  const isMobile = useIsMobile()
  const { t } = useLocale()
  const { data: user, isLoading } = useCurrentUser({ silent: true })
  const { open } = useLoginModal()

  useSeo({
    title: t(
      'Tabular Hub: Thiết kế Pipeline xử lý dữ liệu trực quan cho CSV, Parquet & JSON',
      'Tabular Hub: Visual Data Workflows for CSV, Parquet & JSON',
    ),
  })

  useEffect(() => {
    if (user && consumeLoginIntent()) navigate('/app', { replace: true })
  }, [user, navigate])

  useEffect(() => {
    if (!isLoading && !user && (location.state as { login?: boolean } | null)?.login) {
      open()
      navigate(location.pathname, { replace: true, state: null })
    }
  }, [isLoading, user, location, open, navigate])

  useEffect(() => {
    if (new URLSearchParams(location.search).has('auth_error')) {
      open()
      navigate(location.pathname, { replace: true, state: null })
    }
  }, [location, open, navigate])

  return (
    <div className="hm">
      <header className="hm-nav">
        <div className="hm-nav-in">
          <Brand />
          <nav>
            {user ? (
              <Link to="/app">
                <GridIcon className="w-4 h-4" />
                Workspaces
              </Link>
            ) : (
              <button type="button" onClick={open}>
                <GridIcon className="w-4 h-4" />
                Workspaces
              </button>
            )}
            <Link to="/guide">
              <BookIcon className="w-4 h-4" />
              {t('Hướng dẫn', 'Guide')}
            </Link>
            <a href={DOCS_URL} target="_blank" rel="noreferrer">
              <BookIcon className="w-4 h-4" />
              {t('Tài liệu', 'Docs')}
            </a>
            <a href={HUB_REPO_URL} target="_blank" rel="noreferrer">
              <GitHubIcon className="w-4 h-4" />
              GitHub
            </a>
          </nav>
          <div className="hm-nav-end">
            <LanguageToggle compact={isMobile} />
            <ThemeToggle compact={isMobile} />
            {user ? <UserMenu /> : <EntryAction size="md" label={t('Đăng nhập', 'Sign in')} />}
          </div>
        </div>
      </header>

      <section className="hm-sec hm-hero">
        <GridPattern cellSize={28} className="hm-mask opacity-70" />
        <NodeOverlay className="opacity-60" />

        <div className="hm-hero-grid">
          <div className="rise">
            <h1>
              {t(
                <>
                  Bớt viết script, <mark>Kéo thả nhiều hơn</mark>
                </>,
                <>
                  Script Less, <mark>Drag More</mark>
                </>,
              )}
            </h1>
            <p className="hm-lead">
              {t(
                <>
                  Tabular Hub là ứng dụng xây dựng pipeline xử lý dữ liệu bằng thao tác kéo thả. Đặt các bước lên canvas, kết nối thành luồng và chạy trên dữ
                  liệu thật — tích hợp sẵn lọc, join và tổng hợp dữ liệu. Vận hành bởi{' '}
                </>,
                <>
                  Tabular Hub is an app for building data processing flows by drag and drop. Place steps on a canvas, connect them into a flow, and run it on
                  real data - filtering, joins, and aggregations included. Powered by{' '}
                </>,
              )}
              <a href={ENGINE_REPO_URL} target="_blank" rel="noreferrer">
                Tabular Manner
              </a>
              .
            </p>

            <div className="hm-cta">
              <EntryAction size="lg" label={t('Bắt đầu ngay', 'Get started')} />
              <a href={DOCS_URL} target="_blank" rel="noreferrer" className="btn btn-outline btn-lg">
                {t('Xem tài liệu', 'Read the docs')}
              </a>
            </div>

            <div>
              <div className="kicker hm-tech-label">{t('Xây dựng với', 'Built with')}</div>
              <div className="hm-tech">
                {['Python', 'Polars', 'FastAPI', 'React', 'TypeScript', 'PostgreSQL'].map((tech) => (
                  <span key={tech}>
                    <TechIcon name={tech} />
                    {tech}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="rise" style={{ animationDelay: '0.12s' }}>
            <PipelineCarousel />
          </div>
        </div>
      </section>

      <Section>
        <div className="hm-steps-grid">
          <div>
            <span className="kicker">{t('Cách hoạt động', 'How it works')}</span>
            <h2 className="hm-h2">{t('Từ canvas trống đến lượt chạy hoàn chỉnh', 'From an empty canvas to a finished run')}</h2>
          </div>
          <div className="hm-steps">
            <Step
              index="01"
              title={t('Thiết kế', 'Design')}
              description={t(
                'Đưa dataset vào, chọn các node có sẵn hoặc node tùy chỉnh của riêng bạn và nối chúng thành pipeline trên canvas.',
                'Bring in a dataset, then choose from built-in steps or your own custom ones and connect them into a flow on the canvas.',
              )}
            />
            <Step
              index="02"
              title={t('Kiểm tra', 'Validate')}
              description={t(
                'Rà soát lỗi cấu hình trên đồ thị trước khi chạy, chỉ thẳng về đúng node đang gặp vấn đề để sửa ngay.',
                'Check the graph for configuration errors before anything runs, with problems pointing straight back to the node that caused them.',
              )}
            />
            <Step
              index="03"
              title={t('Thực thi', 'Run')}
              description={t(
                'Pipeline xử lý dữ liệu từng bước ở tiến trình nền, giúp giao diện canvas luôn mượt mà trong suốt quá trình chạy.',
                'The workflow processes your data step by step in the background, so the canvas stays responsive while it works.',
              )}
            />
            <Step
              index="04"
              title={t('Theo dõi', 'Track')}
              description={t(
                'Quan sát tiến độ từng node theo thời gian thực, dừng lượt chạy bất cứ lúc nào và xem lại toàn bộ lịch sử chạy trước đó.',
                'Watch progress node by node as it happens, stop a run partway through, and look back at any past run later.',
              )}
            />
          </div>
        </div>
      </Section>

      <Section>
        <span className="kicker">{t('Tính năng nổi bật', 'What you get')}</span>
        <h2 className="hm-h2">{t('Canvas trực quan trên nền tảng xử lý thực thụ', 'A canvas, a real library underneath it')}</h2>

        <div className="hm-feats">
          <Feature
            category="Transform"
            icon={
              <svg {...FEATURE_ICON}>
                <circle cx="6" cy="6" r="2.5" />
                <circle cx="18" cy="6" r="2.5" />
                <circle cx="12" cy="18" r="2.5" />
                <path d="M8.5 6h7M7 8l4 8M17 8l-4 8" />
              </svg>
            }
            title={t('Canvas đồ thị trực quan', 'Visual graph canvas')}
            description={t(
              'Kéo các node lên canvas và nối lại với nhau — tách một luồng thành nhiều nhánh hoặc gộp hai nguồn bằng phép join mà không cần viết code.',
              'Drag nodes onto a canvas and wire them together - branch a flow into two paths or merge two sources with a join, no code required.',
            )}
          />
          <Feature
            category="IO"
            icon={
              <svg {...FEATURE_ICON}>
                <path d="M3 12h4l3-8 4 16 3-8h4" />
              </svg>
            }
            title={t('Theo dõi tiến độ trực tiếp', 'Live run tracking')}
            description={t(
              'Mỗi lượt chạy đều truyền trực tiếp trạng thái từng node theo thời gian thực và có thể hủy ngay lập tức khi không còn cần thiết.',
              "Every run streams its progress node by node over a live connection, and can be cancelled the moment it's no longer needed.",
            )}
          />
          <Feature
            category="Custom"
            icon={
              <svg {...FEATURE_ICON}>
                <path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14" />
              </svg>
            }
            title={t('Node tùy chỉnh an toàn', 'Custom nodes')}
            description={t(
              'Tự định nghĩa bước biến đổi riêng bằng biểu thức chạy trong môi trường cô lập (sandbox) — an toàn trên hạ tầng dùng chung, không thực thi mã tùy ý.',
              'Define your own transform steps with sandboxed expressions - safe to run on shared infrastructure, no arbitrary code execution.',
            )}
          />
          <Feature
            category="IO"
            icon={
              <svg {...FEATURE_ICON}>
                <ellipse cx="12" cy="6" rx="8" ry="3" />
                <path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />
              </svg>
            }
            title={t('Đa dạng nguồn dữ liệu', 'Bring your own data')}
            description={t(
              'Nhập file CSV, Parquet hoặc Arrow, hay đọc trực tiếp từ S3 và Postgres mà không phải thay đổi cách thiết kế phần còn lại của pipeline.',
              'Import CSV, Parquet, or Arrow files, or read straight from S3 and Postgres, without changing how the rest of the flow is built.',
            )}
          />
          <Feature
            category="Merge"
            icon={
              <svg {...FEATURE_ICON}>
                <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />
              </svg>
            }
            title={t('Tăng tốc bởi Polars', 'Built on Polars')}
            description={t(
              'Toàn bộ các bước được biên dịch thành một truy vấn lazy duy nhất, giúp pipeline xử lý mượt cả những tập dữ liệu vượt quá dung lượng bộ nhớ.',
              'Every step compiles into a single lazy query, so pipelines scale past what fits comfortably in memory.',
            )}
          />
          <Feature
            category="Transform"
            icon={
              <svg {...FEATURE_ICON}>
                <rect x="3" y="3" width="8" height="8" rx="2" />
                <rect x="13" y="3" width="8" height="8" rx="2" />
                <rect x="3" y="13" width="8" height="8" rx="2" />
                <rect x="13" y="13" width="8" height="8" rx="2" />
              </svg>
            }
            title={t('Workspace tách biệt', 'Isolated workspaces')}
            description={t(
              'Mỗi Workspace quản lý riêng danh sách dataset, node tùy chỉnh và lịch sử chạy, tách biệt gọn gàng với các dự án khác.',
              'Each workspace keeps its own datasets, custom nodes, and run history, separate from everything else in the hub.',
            )}
          />
        </div>
      </Section>

      <Section>
        <div className="hm-os">
          <span className="kicker">{t('Đám mây hoặc tự triển khai', 'Hosted or self-hosted')}</span>
          <h2 className="hm-h2" style={{ maxWidth: '28ch' }}>
            {t('Dùng ngay trên đám mây, hoặc tự vận hành', 'Use it as a service, or run it yourself')}
          </h2>
          <p>
            {t(
              <>
                Tabular Hub có sẵn dưới dạng dịch vụ đám mây: đăng nhập là bắt đầu thiết kế ngay với gói miễn phí, hoặc nâng cấp khi cần thêm tài nguyên. Toàn
                bộ mã nguồn được mở công khai theo giấy phép MIT cùng với thư viện lõi{' '}
              </>,
              <>
                Tabular Hub is available as a hosted service: sign in and start building, on a free plan or a paid one when you need more room. The code is
                public and MIT licensed too, together with its engine,{' '}
              </>,
            )}
            <a href={ENGINE_REPO_URL} target="_blank" rel="noreferrer">
              Tabular Manner
            </a>
            {t(
              ', để bạn có thể tự triển khai bản riêng. Khi tự host, bạn có thể tắt đăng nhập và thanh toán: ứng dụng mở thẳng vào Workspaces và sử dụng toàn bộ phần cứng máy chủ của bạn mà không bị giới hạn theo gói.',
              ', so you can run your own copy. On a self-hosted instance, sign-in and payments are switches you can turn off: it then opens straight to your workspaces and runs on your own hardware instead of plan quotas.',
            )}
          </p>
        </div>

        <div className="hm-repos">
          <Option
            eyebrow="tabular.site"
            title={t('Dịch vụ đám mây', 'Hosted service')}
            description={t(
              'Không cần cài đặt hay bảo trì. Đăng nhập bằng Google hoặc GitHub, bắt đầu với gói Free và nâng cấp lên Pro hoặc Team khi cần thêm dung lượng lưu trữ, RAM và số lượt chạy đồng thời.',
              'Nothing to install or maintain. Sign in with Google or GitHub, start on the Free plan, and upgrade to Pro or Team for more storage, memory and concurrent runs.',
            )}
            tags={[t('Gói Free', 'Free plan'), 'Pro & Team', t('Quản lý sẵn', 'Managed')]}
            icon={
              <svg {...FEATURE_ICON}>
                <path d="M17.5 19a4.5 4.5 0 1 0-1.4-8.8A6 6 0 0 0 4.5 12 3.5 3.5 0 0 0 6 19h11.5Z" />
              </svg>
            }
            actions={<EntryAction size="md" label={t('Bắt đầu ngay', 'Get started')} />}
          />
          <Option
            eyebrow="Minh1billion / tabular-hub"
            title={t('Tự triển khai (Self-host)', 'Self-host')}
            description={t(
              'Chạy trọn bộ hệ thống bằng Docker Compose trên máy riêng của bạn. Đăng nhập và thanh toán đều là tùy chọn; khi tắt thanh toán sẽ không còn giới hạn gói, tận dụng tối đa RAM, CPU và ổ cứng sẵn có.',
              'Run the full stack with Docker Compose on your own machine. Sign-in and billing are optional, and with billing off there are no plan limits: runs use the memory, CPU and disk you have.',
            )}
            tags={['Docker Compose', t('Phần cứng riêng', 'Your hardware'), 'MIT']}
            icon={<GitHubIcon />}
            actions={
              <>
                <a href={SELF_HOST_URL} target="_blank" rel="noreferrer" className="btn btn-deep btn-md">
                  <GitHubIcon />
                  {t('Hướng dẫn tự triển khai', 'Self-hosting guide')}
                </a>
                <a href={HUB_REPO_URL} target="_blank" rel="noreferrer" className="btn btn-outline btn-md">
                  {t('Xem mã nguồn', 'View source')}
                </a>
              </>
            }
          />
        </div>
      </Section>

      <footer className="hm-foot">
        <div className="hm-foot-in">
          <div className="hm-foot-brand">
            <img src={logo} alt="" />
            <strong>Tabular Hub</strong>
            <small>{t('Giấy phép MIT', 'MIT licensed')}</small>
          </div>
          <nav>
            <a href={DOCS_URL} target="_blank" rel="noreferrer">
              {t('Tài liệu', 'Documentation')}
            </a>
            <a href={ENGINE_REPO_URL} target="_blank" rel="noreferrer">
              {t('Thư viện lõi', 'Core library')}
            </a>
            <a href={HUB_REPO_URL} target="_blank" rel="noreferrer">
              {t('Ứng dụng', 'Application')}
            </a>
            {user ? (
              <Link to="/app">{t('Mở Workspaces', 'Open workspaces')}</Link>
            ) : (
              <button type="button" onClick={open}>
                {t('Đăng nhập', 'Sign in')}
              </button>
            )}
          </nav>
        </div>
      </footer>
    </div>
  )
}
