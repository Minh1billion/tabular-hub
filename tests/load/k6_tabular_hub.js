// Load test for the Tabular Hub API. See tests/README.md for usage.
//
// Scenarios (choose with SCENARIOS, default: all). Each one has a test id.
//   PF-01 browse   read-heavy traffic: lists, dataset preview, run history, account
//   PF-02 runs     start a pipeline, wait for it to finish, remove its output
//   PF-03 imports  upload a CSV through presign > upload > confirm and wait for the import
//   PF-04 crud     create, rename and delete a workspace
//
// Profiles (choose with PROFILE, default: load)
//   smoke    ~30s, checks the script and the stack work
//   load     ~2 min, typical busy period
//   stress   ~5 min, ramps well past normal traffic to find the breaking point
//   soak     ~30 min at steady traffic, to catch leaks and slow degradation
//
// Without ACCESS_TOKEN only /health is exercised. Otherwise setup() creates its own workspace with a dataset
// and teardown() deletes it, so nothing needs to be prepared by hand.

import http from 'k6/http'
import { check, group, sleep } from 'k6'
import { Counter, Rate, Trend } from 'k6/metrics'

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:8000').replace(/\/$/, '')
const TOKEN = __ENV.ACCESS_TOKEN || ''
const PROFILE = __ENV.PROFILE || 'load'
const THINK_TIME = Number(__ENV.THINK_TIME || 0.5)
const DATA_ROWS = Number(__ENV.DATA_ROWS || 2000)
const IMPORT_ROWS = Number(__ENV.IMPORT_ROWS || 500)
const RUN_TIMEOUT_S = Number(__ENV.RUN_TIMEOUT_S || 60)
// Latency budgets in milliseconds. Tune them to the hardware the target runs on.
const BROWSE_P95_MS = Number(__ENV.BROWSE_P95_MS || 500)
const BROWSE_P99_MS = Number(__ENV.BROWSE_P99_MS || 1500)
const RUN_P95_MS = Number(__ENV.RUN_P95_MS || 30000)
const IMPORT_P95_MS = Number(__ENV.IMPORT_P95_MS || 20000)
const SUMMARY_FILE = __ENV.SUMMARY_FILE || ''
// Reuse an existing workspace instead of creating one (it is left in place afterwards).
const EXISTING_WORKSPACE_ID = __ENV.WORKSPACE_ID || ''
const EXISTING_DATASET_KEY = __ENV.DATASET_KEY || ''

const PROFILES = {
  smoke: {
    browse: [{ duration: '10s', target: 2 }, { duration: '20s', target: 2 }],
    runs: { rate: 1, timeUnit: '10s', duration: '30s', vus: 3 },
    imports: { rate: 1, timeUnit: '15s', duration: '30s', vus: 2 },
    crud: { duration: '30s' },
  },
  load: {
    browse: [
      { duration: '20s', target: 10 },
      { duration: '40s', target: 30 },
      { duration: '40s', target: 50 },
      { duration: '20s', target: 0 },
    ],
    runs: { rate: 1, timeUnit: '3s', duration: '2m', vus: 8 },
    imports: { rate: 1, timeUnit: '10s', duration: '2m', vus: 4 },
    crud: { duration: '2m' },
  },
  stress: {
    browse: [
      { duration: '30s', target: 30 },
      { duration: '1m', target: 80 },
      { duration: '1m', target: 150 },
      { duration: '1m', target: 250 },
      { duration: '1m', target: 250 },
      { duration: '30s', target: 0 },
    ],
    runs: { rate: 1, timeUnit: '1s', duration: '5m', vus: 40 },
    imports: { rate: 1, timeUnit: '3s', duration: '5m', vus: 15 },
    crud: { duration: '5m' },
  },
  soak: {
    browse: [{ duration: '1m', target: 20 }, { duration: '28m', target: 20 }, { duration: '1m', target: 0 }],
    runs: { rate: 1, timeUnit: '5s', duration: '30m', vus: 6 },
    imports: { rate: 1, timeUnit: '20s', duration: '30m', vus: 3 },
    crud: { duration: '30m' },
  },
}

const profile = PROFILES[PROFILE]
if (!profile) throw new Error(`Unknown PROFILE "${PROFILE}". Use one of: ${Object.keys(PROFILES).join(', ')}`)

const requested = (__ENV.SCENARIOS || 'browse,runs,imports,crud').split(',').map((s) => s.trim()).filter(Boolean)

// Metrics

const runDuration = new Trend('run_duration_ms', true)
const runCompleted = new Rate('run_completed')
const runRejected = new Counter('run_rejected')
const importDuration = new Trend('import_duration_ms', true)
const importCompleted = new Rate('import_completed')

// Options

function buildScenarios() {
  const all = {
    browse: { executor: 'ramping-vus', startVUs: 0, stages: profile.browse, gracefulRampDown: '15s', exec: 'browse' },
    runs: {
      executor: 'constant-arrival-rate',
      rate: profile.runs.rate,
      timeUnit: profile.runs.timeUnit,
      duration: profile.runs.duration,
      preAllocatedVUs: profile.runs.vus,
      maxVUs: profile.runs.vus * 2,
      exec: 'runs',
    },
    imports: {
      executor: 'constant-arrival-rate',
      rate: profile.imports.rate,
      timeUnit: profile.imports.timeUnit,
      duration: profile.imports.duration,
      preAllocatedVUs: profile.imports.vus,
      maxVUs: profile.imports.vus * 2,
      exec: 'imports',
    },
    crud: { executor: 'constant-vus', vus: 1, duration: profile.crud.duration, exec: 'crud' },
  }
  const scenarios = {}
  // Without a token nothing but /health can be called, so only the browse scenario makes sense.
  const names = TOKEN ? requested : ['browse']
  for (const name of names) {
    if (!all[name]) throw new Error(`Unknown scenario "${name}". Use: ${Object.keys(all).join(', ')}`)
    scenarios[name] = all[name]
  }
  return scenarios
}

function buildThresholds(scenarios) {
  const t = {
    checks: ['rate>0.99'],
    'http_req_failed{scenario:browse}': ['rate<0.01'],
    'http_req_duration{scenario:browse}': [`p(95)<${BROWSE_P95_MS}`, `p(99)<${BROWSE_P99_MS}`],
  }
  if (scenarios.runs) {
    t['http_req_duration{name:POST /workspaces/:id/runs}'] = ['p(95)<1000']
    t.run_duration_ms = [`p(95)<${RUN_P95_MS}`]
    t.run_completed = ['rate>0.95']
  }
  if (scenarios.imports) {
    t.import_duration_ms = [`p(95)<${IMPORT_P95_MS}`]
    t.import_completed = ['rate>0.95']
  }
  if (scenarios.crud) {
    t['http_req_duration{scenario:crud}'] = ['p(95)<1000']
  }
  return t
}

const scenarios = buildScenarios()

export const options = {
  scenarios,
  thresholds: buildThresholds(scenarios),
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
}

// Helpers 

const authHeaders = TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}
const jsonHeaders = { ...authHeaders, 'Content-Type': 'application/json' }
const CATEGORIES = ['Electronics', 'Groceries', 'Furniture', 'Sports', 'Books', 'Toys']

function uid() {
  // __ITER does not exist in setup(), where the first import is made.
  const iteration = typeof __ITER === 'undefined' ? 0 : __ITER
  return `${__VU}-${iteration}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`
}

function makeCsv(rows) {
  const lines = ['id,product_name,category,price,stock,rating']
  for (let i = 1; i <= rows; i++) {
    const price = (5 + ((i * 37) % 995) + ((i * 13) % 100) / 100).toFixed(2)
    lines.push(`${i},Product ${i},${CATEGORIES[i % CATEGORIES.length]},${price},${(i * 7) % 300},${(3 + ((i * 11) % 21) / 10).toFixed(1)}`)
  }
  return `${lines.join('\n')}\n`
}

const IMPORT_CSV = makeCsv(IMPORT_ROWS)

/* One API call. `name` groups URLs that contain ids so metrics do not explode into one series per id. */
function call(method, path, { body, name, expected, headers } = {}) {
  const params = { headers: headers || (body !== undefined ? jsonHeaders : authHeaders), tags: { name: name || `${method} ${path}` } }
  if (expected) params.responseCallback = http.expectedStatuses(...expected)
  return http.request(method, `${BASE_URL}${path}`, body !== undefined ? JSON.stringify(body) : null, params)
}

function json(res) {
  try {
    return res.json()
  } catch (e) {
    return null
  }
}

function pipelineSpec(inputKey, outputKey) {
  const nodes = [
    { id: 'n1', name: 'Read', type: 'fetch_internal', params: { key: inputKey } },
    { id: 'n2', name: 'Top rated', type: 'filter', params: { expression: 'df.rating >= 4.0' } },
    { id: 'n3', name: 'Value', type: 'derive', params: { column: 'inventory_value', expression: 'df.price * df.stock' } },
    { id: 'n4', name: 'Per category', type: 'group_by', params: { by: ['category'], aggregations: { inventory_value: 'sum', rating: 'mean' } } },
    { id: 'n5', name: 'Largest first', type: 'sort', params: { by: ['inventory_value'], descending: true } },
    { id: 'n6', name: 'Write', type: 'push_internal', params: { key: outputKey } },
  ].map((n, i) => ({ ...n, position: { x: 80 + i * 190, y: 160 } }))
  return { name: 'load', nodes, connections: nodes.slice(1).map((n, i) => ({ from: nodes[i].id, to: n.id })) }
}

/* Poll a run until it reaches a final state. Returns the status, or "timeout". */
function waitForRun(workspaceId, runId) {
  const deadline = Date.now() + RUN_TIMEOUT_S * 1000
  while (Date.now() < deadline) {
    const res = call('GET', `/workspaces/${workspaceId}/runs/${runId}`, { name: 'GET /workspaces/:id/runs/:id' })
    const status = res.status === 200 ? json(res).status : null
    if (status === 'completed' || status === 'failed' || status === 'cancelled') return status
    sleep(0.5)
  }
  return 'timeout'
}

/* presign > upload > confirm > wait. Returns true when the dataset was imported. */
function importCsv(workspaceId, key, csv, overwrite) {
  const presign = call('POST', `/workspaces/${workspaceId}/resources/presign-upload`, {
    name: 'POST /workspaces/:id/resources/presign-upload',
    body: {
      key,
      filename: `${key}.csv`,
      format: 'csv',
      overwrite,
      idempotency_key: `load-import-${uid()}`,
      content_length: csv.length,
    },
  })
  if (!check(presign, { 'presign 201': (r) => r.status === 201 })) return false
  const { run_id: runId, upload_url: uploadUrl, upload_fields: fields } = json(presign)

  const target = /^https?:/.test(uploadUrl) ? uploadUrl : `${BASE_URL}${uploadUrl}`
  const upload = http.post(target, { ...fields, file: http.file(csv, `${key}.csv`, 'text/csv') }, { tags: { name: 'POST staging upload' } })
  if (!check(upload, { 'staging upload ok': (r) => r.status >= 200 && r.status < 300 })) return false

  const confirm = call('POST', `/workspaces/${workspaceId}/resources/${runId}/confirm-upload`, { name: 'POST /workspaces/:id/resources/:id/confirm-upload' })
  if (!check(confirm, { 'confirm upload ok': (r) => r.status === 200 || r.status === 201 })) return false

  return waitForRun(workspaceId, runId) === 'completed'
}

// Lifecycle 

export function setup() {
  const health = http.get(`${BASE_URL}/health`)
  if (health.status !== 200) throw new Error(`API at ${BASE_URL} is not healthy (status ${health.status})`)
  if (!TOKEN) {
    console.warn('No ACCESS_TOKEN: only /health is exercised.')
    return { anonymous: true }
  }

  // Billing endpoints only exist when the server runs with BILLING_ENABLED=true.
  const features = json(http.get(`${BASE_URL}/features`)) || {}
  const billing = features.billing_enabled === true

  if (EXISTING_WORKSPACE_ID) {
    return { workspaceId: EXISTING_WORKSPACE_ID, datasetKey: EXISTING_DATASET_KEY, created: false, billing }
  }

  const created = call('POST', '/workspaces', { body: { name: `load${Date.now().toString(36)}` }, name: 'POST /workspaces' })
  if (created.status !== 201) throw new Error(`Could not create the loadtest workspace: ${created.status} ${created.body}`)
  const workspaceId = json(created).id

  const datasetKey = 'load_products'
  if (!importCsv(workspaceId, datasetKey, makeCsv(DATA_ROWS), false)) {
    call('DELETE', `/workspaces/${workspaceId}`, { name: 'DELETE /workspaces/:id' })
    throw new Error('Could not import the loadtest dataset')
  }
  return { workspaceId, datasetKey, created: true, billing }
}

export function teardown(data) {
  if (data.created) call('DELETE', `/workspaces/${data.workspaceId}`, { name: 'DELETE /workspaces/:id', expected: [204, 404] })
}

// Scenarios 

export function browse(data) {
  const health = http.get(`${BASE_URL}/health`, { tags: { name: 'GET /health' } })
  check(health, { 'health 200': (r) => r.status === 200 })
  if (data.anonymous) {
    sleep(THINK_TIME)
    return
  }
  const ws = data.workspaceId

  group('account', () => {
    check(call('GET', '/auth/me'), { 'me 200': (r) => r.status === 200 })
    if (data.billing) check(call('GET', '/billing/subscription'), { 'subscription 200': (r) => r.status === 200 })
  })

  group('workspaces', () => {
    check(call('GET', '/workspaces'), { 'list workspaces 200': (r) => r.status === 200 })
    check(call('GET', `/workspaces/${ws}`, { name: 'GET /workspaces/:id' }), { 'get workspace 200': (r) => r.status === 200 })
    check(call('GET', `/workspaces/${ws}/runs?limit=20&offset=0`, { name: 'GET /workspaces/:id/runs' }), { 'list runs 200': (r) => r.status === 200 })
  })

  if (data.datasetKey) {
    group('datasets', () => {
      check(call('GET', `/workspaces/${ws}/resources`, { name: 'GET /workspaces/:id/resources' }), { 'list datasets 200': (r) => r.status === 200 })
      const offset = Math.floor(Math.random() * 5) * 20
      check(
        call('GET', `/workspaces/${ws}/resources/${data.datasetKey}?limit=20&offset=${offset}`, { name: 'GET /workspaces/:id/resources/:key' }),
        { 'preview 200': (r) => r.status === 200 },
      )
    })
  }

  sleep(THINK_TIME)
}

export function runs(data) {
  if (!data.datasetKey) return
  const ws = data.workspaceId
  const outputKey = `out_${uid()}`.replace(/-/g, '_')

  // 429/402/409 mean the plan's concurrent-run limit was reached. That is the system working as designed,
  // so it is counted instead of failing the test.
  const started = call('POST', `/workspaces/${ws}/runs`, {
    name: 'POST /workspaces/:id/runs',
    body: { spec: pipelineSpec(data.datasetKey, outputKey), idempotency_key: `load-run-${uid()}` },
    expected: [201, 402, 409, 429],
  })
  if (started.status !== 201) {
    runRejected.add(1)
    return
  }

  const begin = Date.now()
  const status = waitForRun(ws, json(started).id)
  runCompleted.add(status === 'completed')
  check(null, { 'run completed': () => status === 'completed' })
  if (status === 'completed') {
    runDuration.add(Date.now() - begin)
    call('DELETE', `/workspaces/${ws}/resources/${outputKey}`, { name: 'DELETE /workspaces/:id/resources/:key', expected: [200, 204, 404] })
  }
}

export function imports(data) {
  if (!data.workspaceId) return
  const key = `imp_${__VU}`
  const begin = Date.now()
  const ok = importCsv(data.workspaceId, key, IMPORT_CSV, true)
  importCompleted.add(ok)
  if (ok) importDuration.add(Date.now() - begin)
}

export function crud() {
  const created = call('POST', '/workspaces', { body: { name: `loadcrud${uid()}` }, name: 'POST /workspaces' })
  if (!check(created, { 'create workspace 201': (r) => r.status === 201 })) {
    sleep(2)
    return
  }
  const id = json(created).id
  check(call('GET', `/workspaces/${id}`, { name: 'GET /workspaces/:id' }), { 'get new workspace 200': (r) => r.status === 200 })
  check(call('PATCH', `/workspaces/${id}`, { body: { name: `loadcrudrenamed${uid()}` }, name: 'PATCH /workspaces/:id' }), { 'rename 200': (r) => r.status === 200 })
  check(call('DELETE', `/workspaces/${id}`, { name: 'DELETE /workspaces/:id' }), { 'delete 204': (r) => r.status === 204 })
  sleep(1)
}

// Summary 

function fmt(value, unit) {
  return value === undefined ? '' : `${value.toFixed(unit === '%' ? 1 : 0)}${unit === '%' ? '%' : 'ms'}`
}

export function handleSummary(data) {
  const m = data.metrics
  const lines = [`\nTabular Hub load test (${PROFILE}) against ${BASE_URL}`, '']
  const row = (label, metric) => {
    const v = m[metric] && m[metric].values
    if (v) lines.push(`  ${label.padEnd(28)} avg ${fmt(v.avg)}  p95 ${fmt(v['p(95)'])}  p99 ${fmt(v['p(99)'])}  max ${fmt(v.max)}`)
  }
  row('all requests', 'http_req_duration')
  row('browse requests', 'http_req_duration{scenario:browse}')
  row('start a run', 'http_req_duration{name:POST /workspaces/:id/runs}')
  row('run, start to finish', 'run_duration_ms')
  row('import, start to finish', 'import_duration_ms')
  lines.push('')
  lines.push(`  requests: ${m.http_reqs.values.count} (${m.http_reqs.values.rate.toFixed(1)}/s)   failed: ${fmt(m.http_req_failed.values.rate * 100, '%')}   checks: ${fmt(m.checks.values.rate * 100, '%')}`)
  if (m.run_rejected) lines.push(`  runs rejected by plan limits: ${m.run_rejected.values.count}`)
  const failed = Object.entries(data.metrics).filter(([, metric]) => metric.thresholds && Object.values(metric.thresholds).some((t) => !t.ok))
  lines.push(failed.length ? `\n  THRESHOLDS FAILED: ${failed.map(([name]) => name).join(', ')}` : '\n  All thresholds passed.')
  lines.push('')

  const out = { stdout: lines.join('\n') }
  if (SUMMARY_FILE) out[SUMMARY_FILE] = JSON.stringify(data, null, 2)
  return out
}
