import fs from 'node:fs'
import path from 'node:path'
import { expect, request as playwrightRequest, type APIRequestContext, type APIResponse } from '@playwright/test'
import type { PipelineSpec } from './pipelines'

export const E2E_PREFIX = 'e2e-'

export interface WorkspaceInfo {
  id: string
  name: string
  spec_version: number
}

export interface RunInfo {
  id: string
  status: string
  kind: string
}

export interface Preview {
  key: string
  row_count: number
  rows: Record<string, unknown>[]
}

const TERMINAL = ['completed', 'failed', 'cancelled']

let counter = 0
export function uniqueName(label: string) {
  counter += 1
  return `${E2E_PREFIX}${label}-${Date.now().toString(36)}${counter}`
}

/**
 * Thin client for the Tabular Hub API. Tests use it to arrange state quickly (workspaces, datasets, runs)
 * so that each browser test can focus on the one behaviour it is about.
 */
export class Api {
  constructor(readonly request: APIRequestContext) {}

  private async json<T>(res: APIResponse, expected: number | number[]): Promise<T> {
    const accepted = Array.isArray(expected) ? expected : [expected]
    if (!accepted.includes(res.status())) {
      throw new Error(`${res.url()} -> ${res.status()}: ${await res.text()}`)
    }
    return (res.status() === 204 ? undefined : await res.json()) as T
  }

  async createWorkspace(name = uniqueName('ws')): Promise<WorkspaceInfo> {
    return this.json(await this.request.post('/workspaces', { data: { name } }), 201)
  }

  async getSpec(id: string): Promise<PipelineSpec | null> {
    return (await this.json<{ spec: PipelineSpec | null }>(await this.request.get(`/workspaces/${id}`), 200)).spec
  }

  async listWorkspaces(): Promise<WorkspaceInfo[]> {
    return this.json(await this.request.get('/workspaces'), 200)
  }

  async deleteWorkspace(id: string) {
    await this.json(await this.request.delete(`/workspaces/${id}`), [204, 404])
  }

  async renameWorkspace(id: string, name: string) {
    return this.json<WorkspaceInfo>(await this.request.patch(`/workspaces/${id}`, { data: { name } }), 200)
  }

  /** Save a pipeline as the workspace's current spec (what the editor loads). */
  async saveSpec(id: string, spec: PipelineSpec) {
    const current = await this.json<WorkspaceInfo>(await this.request.get(`/workspaces/${id}`), 200)
    return this.json<WorkspaceInfo>(
      await this.request.patch(`/workspaces/${id}`, { data: { spec, base_version: current.spec_version } }),
      200,
    )
  }

  async listResources(id: string): Promise<string[]> {
    const body = await this.json<{ keys: string[] }>(await this.request.get(`/workspaces/${id}/resources`), 200)
    return body.keys
  }

  async preview(id: string, key: string, limit = 50): Promise<Preview> {
    return this.json(await this.request.get(`/workspaces/${id}/resources/${encodeURIComponent(key)}?limit=${limit}&offset=0`), 200)
  }

  /** Upload a CSV through the same presign -> upload -> confirm flow the browser uses, and wait for the import. */
  async importCsv(id: string, key: string, source: string | Buffer, opts: { overwrite?: boolean } = {}) {
    const buffer = typeof source === 'string' ? fs.readFileSync(source) : source
    const filename = typeof source === 'string' ? path.basename(source) : `${key}.csv`
    const presign = await this.json<{ run_id: string; upload_url: string; upload_fields: Record<string, string> }>(
      await this.request.post(`/workspaces/${id}/resources/presign-upload`, {
        data: {
          key,
          filename,
          format: 'csv',
          overwrite: opts.overwrite ?? false,
          idempotency_key: `e2e-import-${key}-${Date.now()}-${Math.random()}`,
          content_length: buffer.length,
        },
      }),
      201,
    )
    // The upload goes to the API itself (local backend) or to object storage, so it is not tied to our base URL.
    // No Authorization header here: the presigned fields already authorise the upload, and S3 storage
    // answers 400 when a bearer token is sent along.
    const storage = await playwrightRequest.newContext()
    try {
      const upload = await storage.post(presign.upload_url, {
        multipart: { ...presign.upload_fields, file: { name: filename, mimeType: 'text/csv', buffer } },
      })
      expect(upload.ok(), `staging upload failed: ${upload.status()} ${await upload.text()}`).toBeTruthy()
    } finally {
      await storage.dispose()
    }
    await this.json(await this.request.post(`/workspaces/${id}/resources/${presign.run_id}/confirm-upload`), [200, 201])
    const run = await this.waitForRun(id, presign.run_id)
    expect(run.status, `import of "${key}" did not complete`).toBe('completed')
  }

  async createRun(id: string, spec: PipelineSpec | { name: string; nodes: unknown[]; connections: unknown[] }): Promise<RunInfo> {
    return this.json(
      await this.request.post(`/workspaces/${id}/runs`, {
        data: { spec, idempotency_key: `e2e-run-${Date.now()}-${Math.random()}` },
      }),
      201,
    )
  }

  async getRun(id: string, runId: string): Promise<RunInfo> {
    return this.json(await this.request.get(`/workspaces/${id}/runs/${runId}`), 200)
  }

  async cancelRun(id: string, runId: string) {
    return this.request.post(`/workspaces/${id}/runs/${runId}/cancel`)
  }

  async waitForRun(id: string, runId: string, timeoutMs = 45_000): Promise<RunInfo> {
    let last: RunInfo | undefined
    await expect
      .poll(
        async () => {
          last = await this.getRun(id, runId)
          return TERMINAL.includes(last.status)
        },
        { timeout: timeoutMs, message: `run ${runId} did not finish` },
      )
      .toBe(true)
    return last!
  }
}
