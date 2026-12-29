import { createHash } from 'node:crypto'
import type { Store } from '@netlify/blobs'
import type { Workspace } from './api.ts'

export type Queryable = {
  query: (
    text: string,
    args?: unknown[],
  ) => Promise<{ rows: Record<string, any>[] }>
}
export type Database = {
  transaction: (
    run: (client: Queryable) => Promise<Response>,
  ) => Promise<Response>
  legacy?: Pick<Store, 'get'>
}
export const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex')

export class Records {
  // Reports are immutable and each visit change advances its status.
  private loaded = new Map<
    string,
    { reportIds: Set<string>; statuses: Map<string, string> }
  >()
  private client: Queryable
  private legacy?: Database['legacy']
  constructor(client: Queryable, legacy?: Database['legacy']) {
    this.client = client
    this.legacy = legacy
  }
  private async first(sql: string, ...args: unknown[]) {
    return (await this.client.query(sql, args)).rows[0]
  }

  async read(key: string): Promise<Workspace | null> {
    const row = await this.first(
      `SELECT state,
      (SELECT jsonb_agg(data ORDER BY recorded_at DESC,report_id) FROM hn_reports WHERE workspace_id=w.id) reports,
      (SELECT jsonb_agg(data ORDER BY opened_at DESC,visit_id) FROM hn_visits WHERE workspace_id=w.id) visits
      FROM hn_workspaces w WHERE session_key=$1`,
      key,
    )
    if (row) {
      const workspace: Workspace = {
        ...row.state,
        reports: row.reports ?? [],
        visits: row.visits ?? [],
      }
      this.loaded.set(key, {
        reportIds: new Set(workspace.reports.map((r) => r.id)),
        statuses: new Map(workspace.visits.map((v) => [v.id, v.status])),
      })
      return workspace
    }
    if (
      !this.legacy ||
      (await this.first(
        'SELECT 1 FROM hn_closed_sessions WHERE session_key=$1',
        key,
      ))
    )
      return null
    // Migrate on first use only. Blobs are never written by this version.
    const old: Workspace | null = await this.legacy.get(key, { type: 'json' })
    if (!old) return null
    if (!(await this.save(key, old))) throw new ConcurrentUpdate()
    return old
  }

  async lookup(token: string): Promise<string | null> {
    const digest = hash(token)
    const row = await this.first(
      'SELECT session_key FROM hn_workspaces WHERE qr_digest=$1',
      digest,
    )
    return (
      row?.session_key ??
      (await this.legacy?.get('qr/' + digest, { type: 'text' })) ??
      null
    )
  }

  async close(key: string) {
    await this.client.query(
      'INSERT INTO hn_closed_sessions(session_key) VALUES ($1) ON CONFLICT DO NOTHING',
      [key],
    )
    await this.client.query('DELETE FROM hn_workspaces WHERE session_key=$1', [
      key,
    ])
  }

  async save(key: string, d: Workspace, expected?: number, reset = false) {
    const { reports: allReports, visits: allVisits, ...state } = d
    const previous = reset ? undefined : this.loaded.get(key)
    const reports = allReports.filter((r) => !previous?.reportIds.has(r.id))
    const visits = allVisits.filter(
      (v) => previous?.statuses.get(v.id) !== v.status,
    )
    state.logs = state.logs.slice(0, 200)
    const args = [key, JSON.stringify(state), d.token ? hash(d.token) : null]
    const row =
      expected === undefined
        ? await this.first(
            `INSERT INTO hn_workspaces(session_key,state,qr_digest)
        VALUES ($1,$2,$3) ON CONFLICT(session_key) DO NOTHING RETURNING id`,
            ...args,
          )
        : await this.first(
            `UPDATE hn_workspaces SET state=$2, qr_digest=$3, updated_at=now()
        WHERE session_key=$1 AND revision=$4 RETURNING id`,
            ...args,
            expected,
          )
    if (!row) return false
    if (reset) {
      await this.client.query('DELETE FROM hn_visits WHERE workspace_id=$1', [
        row.id,
      ])
      await this.client.query('DELETE FROM hn_reports WHERE workspace_id=$1', [
        row.id,
      ])
    }
    if (visits.length)
      await this.client.query(
        `INSERT INTO hn_visits(workspace_id,data,opened_at)
      SELECT $1,v,to_timestamp((v->>'at')::float8/1000) FROM jsonb_array_elements($2::jsonb) v
      ON CONFLICT (workspace_id,visit_id) DO UPDATE SET data=excluded.data
      WHERE hn_visits.data IS DISTINCT FROM excluded.data`,
        [row.id, JSON.stringify(visits)],
      )
    if (reports.length)
      await this.client.query(
        `INSERT INTO hn_reports(workspace_id,data,recorded_at,source)
      SELECT $1,r,to_timestamp((r->>'at')::float8/1000),
        CASE WHEN r->>'id' IN ('HN-3812','HN-3809','HN-3801','HN-3798') THEN 'sample'
        WHEN $3::jsonb ? (r->>'id') THEN 'received'
        WHEN r->>'org'='0' THEN 'self_test' ELSE 'facility' END
      FROM jsonb_array_elements($2::jsonb) r ON CONFLICT (workspace_id,report_id) DO NOTHING`,
        [row.id, JSON.stringify(reports), JSON.stringify(d.incoming)],
      )
    return true
  }
}

export class ConcurrentUpdate extends Error {}

// Commit the staff visit and consumption of the patient's QR together.
export async function inTransaction(
  client: Queryable,
  run: (client: Queryable) => Promise<Response>,
) {
  await client.query('BEGIN')
  try {
    const result = await run(client)
    await client.query(result.ok ? 'COMMIT' : 'ROLLBACK')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  }
}
