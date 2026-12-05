import http from 'k6/http'
import { check, sleep } from 'k6'

export const options = {
  stages: [
    { duration: '20s', target: 10 },
    { duration: '40s', target: 30 },
    { duration: '40s', target: 50 },
    { duration: '20s', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<500'],
    http_req_failed: ['rate<0.01'],
  },
}

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8000'
const TOKEN = __ENV.ACCESS_TOKEN || ''
const WORKSPACE_ID = __ENV.WORKSPACE_ID || ''

const headers = TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}

export default function () {
  const health = http.get(`${BASE_URL}/health`)
  check(health, { 'health 200': (r) => r.status === 200 })

  if (TOKEN) {
    const ws = http.get(`${BASE_URL}/workspaces`, { headers })
    check(ws, { 'list workspaces 200': (r) => r.status === 200 })

    const sub = http.get(`${BASE_URL}/billing/subscription`, { headers })
    check(sub, { 'subscription 200': (r) => r.status === 200 })

    if (WORKSPACE_ID) {
      const runs = http.get(`${BASE_URL}/workspaces/${WORKSPACE_ID}/runs?limit=20`, { headers })
      check(runs, { 'list runs 200': (r) => r.status === 200 })
    }
  }

  sleep(0.5)
}
