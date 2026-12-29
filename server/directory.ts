import type { Queryable } from './database.ts'

type Destination = { endpoint: string; key: string }
type Pool = { connect(): Promise<Queryable & { release(): void }> }

// Pin delivery to an explicitly selected Supabase project and production only.
// No request parameter or client-side environment variable can select a host.
export function destination(
  env: NodeJS.ProcessEnv,
  context?: string,
): Destination | null {
  const project = env.HN_DIRECTORY_PROJECT
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY
  if (
    context !== 'production' ||
    !project ||
    !/^[a-z0-9]{20}$/.test(project) ||
    !key
  )
    return null
  return {
    endpoint:
      'https://' + project + '.supabase.co/rest/v1/rpc/hn_sync_directory',
    key,
  }
}

export async function drainDirectory(
  pool: Pool,
  to: Destination,
  send = fetch,
) {
  // Never hold a SQL transaction or connection while contacting Supabase.
  // A single batch per request caps work. Oldest outstanding changes go first.
  const client = await pool.connect()
  let batch
  try {
    batch = (
      await client.query(`SELECT workspace_id::text, version::text, snapshot
      FROM hn_directory_payload ORDER BY queued_at, workspace_id LIMIT 20`)
    ).rows
  } finally {
    client.release()
  }
  if (!batch.length) return 0
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: to.key,
  }
  if (!to.key.startsWith('sb_secret_'))
    headers.Authorization = 'Bearer ' + to.key
  const res = await send(to.endpoint, {
    method: 'POST',
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(6000),
    body: JSON.stringify({ changes: batch }),
  })
  if (!res.ok) throw Error('Directory sync refused')
  const accepted = await res.json()
  if (!Number.isInteger(accepted) || accepted < 0 || accepted > batch.length)
    throw Error('Unexpected sync response')
  // Delete only acknowledged versions. Racing writes remain pending.
  const ack = await pool.connect()
  try {
    await ack.query(
      `DELETE FROM hn_directory_queue q
      USING jsonb_to_recordset($1::jsonb) AS sent(workspace_id bigint, version bigint)
      WHERE q.workspace_id=sent.workspace_id AND q.version=sent.version`,
      [
        JSON.stringify(
          batch.map(({ workspace_id, version }) => ({ workspace_id, version })),
        ),
      ],
    )
  } finally {
    ack.release()
  }
  return batch.length
}
