import { KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeftIcon, ArrowRightIcon } from '@/shared/components/ui/icons'
import { NodeIcon } from '@/modules/editor/nodes/icons'
import { nodeLabel } from '@/modules/editor/nodes/lib/nodeMeta'
import { TranslateFn, useLocale } from '@/shared/hooks/useLocale'
import { cn } from '@/shared/lib/cn'

type Category = 'IO' | 'Transform' | 'Merge'

interface PreviewNode {
  id: string
  type: string
  category: Category
  x: number
  y: number
  label?: string
  ports?: 2
}

interface PreviewEdge {
  from: string
  to: string
  port?: 0 | 1
}

interface Example {
  id: string
  file: string
  title: string
  description: string
  nodes: PreviewNode[]
  edges: PreviewEdge[]
}

const STAGE_W = 620
const STAGE_H = 320
const NODE_W = 110
const TILE = 56
const ARROW_GAP = 5
const AUTOPLAY_MS = 6500
const ARROW_ID = 'pv-arrow'

function buildExamples(t: TranslateFn): Example[] {
  return [
    {
      id: 'clean',
      file: 'basic_clean_pipeline.json',
      title: t('Làm sạch và xuất dữ liệu', 'Clean and export'),
      description: t('Tải dataset vào, làm sạch từng bước và lưu lại kết quả.', 'Load a dataset, tidy it up step by step and save the result.'),
      nodes: [
        { id: 'a', type: 'fetch_internal', category: 'IO', label: 'sample_products', x: 0, y: 95 },
        { id: 'b', type: 'select', category: 'Transform', x: 170, y: 150 },
        { id: 'c', type: 'filter', category: 'Transform', label: t('Dòng hợp lệ', 'Valid rows'), x: 340, y: 95 },
        { id: 'd', type: 'push_internal', category: 'IO', label: 'clean_products', x: 510, y: 150 },
      ],
      edges: [
        { from: 'a', to: 'b' },
        { from: 'b', to: 'c' },
        { from: 'c', to: 'd' },
      ],
    },
    {
      id: 'join',
      file: 'join_orders_customers.json',
      title: t('Kết nối hai bảng (Join)', 'Join two tables'),
      description: t('Ghép hai dataset theo cột khóa chung, sau đó tổng hợp kết quả.', 'Combine two datasets on matching columns, then summarize the result.'),
      nodes: [
        { id: 'a', type: 'fetch_internal', category: 'IO', label: 'orders', x: 0, y: 40 },
        { id: 'b', type: 'fetch_internal', category: 'IO', label: 'customers', x: 0, y: 190 },
        { id: 'c', type: 'join', category: 'Merge', x: 170, y: 115, ports: 2 },
        { id: 'd', type: 'group_by', category: 'Transform', x: 340, y: 115 },
        { id: 'e', type: 'push_internal', category: 'IO', label: 'sales_by_region', x: 510, y: 115 },
      ],
      edges: [
        { from: 'a', to: 'c', port: 0 },
        { from: 'b', to: 'c', port: 1 },
        { from: 'c', to: 'd' },
        { from: 'd', to: 'e' },
      ],
    },
    {
      id: 'fan-out',
      file: 'fan_out_pipeline.json',
      title: t('Rẽ nhánh nhiều đầu ra', 'Branch into many outputs'),
      description: t('Đưa một dataset đi qua nhiều nhánh xử lý song song và lưu riêng từng kết quả.', 'Send one dataset down several paths and save each result on its own.'),
      nodes: [
        { id: 'a', type: 'fetch_internal', category: 'IO', label: 'sample_products', x: 85, y: 115 },
        { id: 'b', type: 'filter', category: 'Transform', label: t('Đánh giá cao', 'Top rated'), x: 255, y: 10 },
        { id: 'c', type: 'filter', category: 'Transform', label: t('Sắp hết hàng', 'Low stock'), x: 255, y: 115 },
        { id: 'd', type: 'group_by', category: 'Transform', label: t('Tổng theo danh mục', 'Category totals'), x: 255, y: 220 },
        { id: 'e', type: 'push_internal', category: 'IO', label: 'top_rated', x: 425, y: 10 },
        { id: 'f', type: 'push_internal', category: 'IO', label: 'low_stock', x: 425, y: 115 },
        { id: 'g', type: 'push_internal', category: 'IO', label: 'by_category', x: 425, y: 220 },
      ],
      edges: [
        { from: 'a', to: 'b' },
        { from: 'a', to: 'c' },
        { from: 'a', to: 'd' },
        { from: 'b', to: 'e' },
        { from: 'c', to: 'f' },
        { from: 'd', to: 'g' },
      ],
    },
    {
      id: 'stack',
      file: 'stack_monthly_sales.json',
      title: t('Gộp nhiều nguồn dữ liệu', 'Stack many sources'),
      description: t('Nối nhiều bảng dữ liệu cùng cấu trúc thành một và loại bỏ các dòng trùng lặp.', 'Merge any number of tables into one and remove the duplicate rows.'),
      nodes: [
        { id: 'a', type: 'fetch_internal', category: 'IO', label: 'jan_sales', x: 0, y: 10 },
        { id: 'b', type: 'fetch_internal', category: 'IO', label: 'feb_sales', x: 0, y: 115 },
        { id: 'c', type: 'fetch_internal', category: 'IO', label: 'mar_sales', x: 0, y: 220 },
        { id: 'd', type: 'union', category: 'Merge', x: 170, y: 115 },
        { id: 'e', type: 'drop_duplicates', category: 'Transform', x: 340, y: 115 },
        { id: 'f', type: 'push_internal', category: 'IO', label: 'all_sales', x: 510, y: 115 },
      ],
      edges: [
        { from: 'a', to: 'd' },
        { from: 'b', to: 'd' },
        { from: 'c', to: 'd' },
        { from: 'd', to: 'e' },
        { from: 'e', to: 'f' },
      ],
    },
  ]
}

function tileLeft(node: PreviewNode) {
  return node.x + (NODE_W - TILE) / 2
}

function inputY(node: PreviewNode, port?: 0 | 1) {
  if (node.ports === 2) return node.y + TILE * (port === 1 ? 0.7 : 0.3)
  return node.y + TILE / 2
}

function edgePath(x1: number, y1: number, x2: number, y2: number) {
  if (Math.abs(y1 - y2) < 0.5) return `M ${x1} ${y1} H ${x2}`
  const mid = (x1 + x2) / 2
  const radius = Math.min(10, Math.abs(y2 - y1) / 2, Math.abs(mid - x1))
  const dir = y2 > y1 ? 1 : -1
  return `M ${x1} ${y1} H ${mid - radius} Q ${mid} ${y1} ${mid} ${y1 + dir * radius} V ${y2 - dir * radius} Q ${mid} ${y2} ${mid + radius} ${y2} H ${x2}`
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setReduced(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return reduced
}

function Stage({ example, animated }: { example: Example; animated: boolean }) {
  const byId = new Map(example.nodes.map((node) => [node.id, node]))

  return (
    <>
      <svg className="pv-edges" width={STAGE_W} height={STAGE_H} aria-hidden="true">
        <defs>
          <marker id={ARROW_ID} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto">
            <path className="pv-arrow" d="M0 0 10 5 0 10z" />
          </marker>
        </defs>
        {example.edges.map((edge, index) => {
          const from = byId.get(edge.from)
          const to = byId.get(edge.to)
          if (!from || !to) return null
          const d = edgePath(tileLeft(from) + TILE, from.y + TILE / 2, tileLeft(to) - ARROW_GAP, inputY(to, edge.port))
          return (
            <g key={`${edge.from}-${edge.to}-${edge.port ?? 0}`}>
              <path className="pv-edge" d={d} markerEnd={`url(#${ARROW_ID})`} />
              {animated && (
                <circle className="pv-pulse" r="3.5" opacity="0">
                  <animateMotion dur="2.8s" begin={`${index * 0.35}s`} repeatCount="indefinite" path={d} />
                  <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.1;0.9;1" dur="2.8s" begin={`${index * 0.35}s`} repeatCount="indefinite" />
                </circle>
              )}
            </g>
          )
        })}
      </svg>
      {example.nodes.map((node, index) => {
        const typeName = nodeLabel(node.type)
        const label = node.label ?? typeName
        return (
          <div key={node.id} className="nx pv-node" data-cat={node.category} style={{ left: node.x, top: node.y, ['--d' as string]: `${index * 80}ms` }}>
            <div className="nx-tile">
              {node.ports === 2 ? (
                <>
                  <span className="pv-handle l" style={{ top: '30%' }} />
                  <span className="pv-handle l" style={{ top: '70%' }} />
                </>
              ) : (
                <span className="pv-handle l" />
              )}
              <NodeIcon type={node.type} category={node.category} className="nx-icon" />
              <span className="pv-handle r" />
            </div>
            <div className="nx-label">
              <span>{label}</span>
            </div>
            {label !== typeName && <small className="nx-type">{typeName}</small>}
          </div>
        )
      })}
    </>
  )
}

export function PipelineCarousel() {
  const { t } = useLocale()
  const examples = useMemo(() => buildExamples(t), [t])
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [scale, setScale] = useState(1)
  const hostRef = useRef<HTMLDivElement>(null)
  const reduced = usePrefersReducedMotion()
  const example = examples[index]

  function go(next: number) {
    setIndex((next + examples.length) % examples.length)
  }

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const update = () => setScale(Math.min(1, host.clientWidth / STAGE_W))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(host)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (paused || reduced) return
    const timer = window.setTimeout(() => setIndex((current) => (current + 1) % examples.length), AUTOPLAY_MS)
    return () => window.clearTimeout(timer)
  }, [index, paused, reduced, examples.length])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowLeft') go(index - 1)
    if (event.key === 'ArrowRight') go(index + 1)
  }

  return (
    <div
      className="hm-win"
      role="group"
      aria-roledescription="carousel"
      aria-label={t('Các pipeline mẫu', 'Example pipelines')}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onKeyDown={onKeyDown}
    >
      <div className="hm-win-bar">
        <i />
        <i />
        <i />
        <span key={example.id}>{example.file}</span>
      </div>

      <div className="hm-win-body">
        <div ref={hostRef} className="hm-stage-host" style={{ height: STAGE_H * scale }}>
          <div key={example.id} className="hm-stage" aria-live={paused ? 'polite' : 'off'} style={{ width: STAGE_W, height: STAGE_H, transform: `scale(${scale})` }}>
            <Stage example={example} animated={!reduced} />
          </div>
        </div>
      </div>

      <div className="pv-foot">
        <div key={example.id} className="pv-caption">
          <strong>{example.title}</strong>
          <span>{example.description}</span>
        </div>
        <div className="pv-controls">
          <button type="button" className="pv-btn" aria-label={t('Ví dụ trước', 'Previous example')} onClick={() => go(index - 1)}>
            <ArrowLeftIcon />
          </button>
          <div className="pv-dots">
            {examples.map((item, i) => (
              <button key={item.id} type="button" className={cn('pv-dot', i === index && 'on')} aria-label={item.title} aria-current={i === index} onClick={() => go(i)} />
            ))}
          </div>
          <button type="button" className="pv-btn" aria-label={t('Ví dụ tiếp theo', 'Next example')} onClick={() => go(index + 1)}>
            <ArrowRightIcon />
          </button>
        </div>
      </div>
    </div>
  )
}
