import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { localDatabase } from '../server/local.mjs'
import { destination, drainDirectory } from '../server/directory.ts'
import { Records } from '../server/database.ts'
import { seed } from '../app/model.ts'

const environment = {
  HN_DIRECTORY_PROJECT: 'a'.repeat(20),
  SUPABASE_SECRET_KEY: 'sb_secret_mock',
}
const to = destination(environment, 'production')
test('Only a configured production project can receive directory updates', () => {
  assert.equal(destination({}, 'production'), null)
  assert.equal(destination(environment, 'deploy-preview'), null)
  assert.equal(
    destination(
      { ...environment, HN_DIRECTORY_PROJECT: 'https://unknown.example' },
      'production',
    ),
    null,
  )
  assert.ok(to.endpoint.endsWith('.supabase.co/rest/v1/rpc/hn_sync_directory'))
})

test('Two databases: private lists, deduplication, retries, raced changes and deletion', async (t) => {
  const { sql } = await localDatabase()
  const owner = new PGlite()
  t.after(async () => {
    await sql.close()
    await owner.close()
  })
  await owner.exec(
    'CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;',
  )
  await owner.exec(
    await readFile(
      new URL(
        '../supabase/migrations/20261229000200_hema_directory.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  )
  const pool = {
    connect: async () => ({ query: sql.query.bind(sql), release() {} }),
  }
  const record = new Records(sql),
    now = Date.now()
  const w = {
    ...seed(now),
    patientId: 'HN-FAKE',
    pending: [],
    incoming: [],
    outbound: [],
    revoked: false,
    token: 'sensitive-qr',
    logs: [{ org: 1, title: 'QR check completed', at: now }],
  }
  const result = {
    id: 'V-123456',
    at: now,
    org: 1,
    who: 'Demo',
    values: { 0: '74', 2: '98' },
    name: 'Health panel',
    demo: true,
  }
  await record.save('demo/privatekey', {
    ...w,
    visits: [
      {
        id: 'W-999',
        who: 'Walk in',
        org: 1,
        at: now,
        status: 'Waiting',
        tests: [],
      },
    ],
    reports: [result, ...w.reports],
  })
  await record.save('demo/receiver', {
    ...w,
    token: '',
    patientId: 'HN-OTHER',
    reports: [result],
    incoming: [result.id],
  })
  let saved
  const transmit = async (_, init) => {
    assert.equal(init.redirect, 'error')
    assert.equal(init.headers.apikey, environment.SUPABASE_SECRET_KEY)
    assert.doesNotMatch(
      init.body,
      /sensitive-qr|privatekey|session_key|qr_digest|HN-3812|outbound|pending|receiver/,
    )
    const { changes } = JSON.parse(init.body)
    saved ??= changes
    await owner.exec('SET ROLE service_role')
    const applied = await owner.query(
      'SELECT public.hn_sync_directory($1::jsonb) AS count',
      [JSON.stringify(changes)],
    )
    await owner.exec('RESET ROLE')
    return Response.json(applied.rows[0].count)
  }
  const count = async (table, db = owner) =>
    (await db.query('SELECT count(*)::int n FROM ' + table)).rows[0].n
  await assert.rejects(
    drainDirectory(pool, to, async () => new Response(null, { status: 503 })),
  )
  assert.equal(await count('hn_directory_queue', sql), 2)
  await drainDirectory(pool, to, async (...args) => {
    const res = await transmit(...args)
    await record.save(
      'demo/privatekey',
      { ...w, name: 'Updated Demo', revision: 1 },
      0,
    )
    return res
  })
  assert.equal(await count('hn_directory_queue', sql), 1)
  for (const [view, n] of Object.entries({
    people: 2,
    visits: 1,
    walk_ins: 1,
    reports: 2,
    results: 2,
    activity: 2,
  })) {
    assert.equal(await count('hema_nexus.' + view), n)
  }
  assert.deepEqual(
    (await owner.query('SELECT DISTINCT patient_id FROM hema_nexus.results'))
      .rows,
    [{ patient_id: 'HN-OTHER' }],
  )
  assert.equal(
    (await owner.query('SELECT patient_id FROM hema_nexus.walk_ins')).rows[0]
      .patient_id,
    null,
  )
  await drainDirectory(pool, to, transmit)
  assert.equal(
    (
      await owner.query(
        "SELECT count(*)::int n FROM hema_nexus.people WHERE display_name='Updated Demo'",
      )
    ).rows[0].n,
    1,
  )
  await record.close('demo/privatekey')
  await drainDirectory(pool, to, transmit)
  assert.equal(await count('hema_nexus.people'), 1)
  assert.equal(await count('hema_nexus.results'), 2)
  await owner.query('SELECT public.hn_sync_directory($1::jsonb)', [
    JSON.stringify(saved),
  ])
  assert.equal(await count('hema_nexus.people'), 1)
  for (const role of ['anon', 'authenticated']) {
    await owner.exec('SET ROLE ' + role)
    await assert.rejects(
      owner.query('SELECT * FROM hema_nexus.people'),
      /permission denied/,
    )
    await assert.rejects(
      owner.query("SELECT public.hn_sync_directory('[]'::jsonb)"),
      /permission denied/,
    )
    await owner.exec('RESET ROLE')
  }
})
