import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getStore } from '@netlify/blobs'
import { BlobsServer } from '@netlify/blobs/server'
import { PDFDocument } from 'pdf-lib'
import { handle } from '../server/api.ts'
import { localDatabase } from '../server/local.mjs'
let server, db, dir, legacy, sql
const origin = 'https://test.example'
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'hn-test-'))
  const token = crypto.randomUUID()
  server = new BlobsServer({ directory: dir, token, logger: () => {} })
  const { port } = await server.start()
  legacy = getStore({
    siteID: 'test',
    apiURL: 'http://127.0.0.1:' + port,
    token,
    name: 'test',
    consistency: 'strong',
  })
  ;({ db, sql } = await localDatabase(undefined, legacy))
})
after(async () => {
  await sql.close()
  await server.stop()
  await rm(dir, { recursive: true, force: true })
})
function browser(cookie = '') {
  let revision
  return {
    async call(org, action = 'load', args = {}, status = 200) {
      const response = await handle(
        new Request(origin + '/api/workspace', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie, origin },
          body: JSON.stringify({ org, action, revision, ...args }),
        }),
        db,
      )
      const result = await response.json()
      assert.equal(response.status, status, action + ' ' + (result.error || ''))
      if (response.ok) {
        const header = response.headers.get('set-cookie')
        assert.match(header, /HttpOnly.*SameSite=Lax.*Secure/)
        cookie = header.split(';')[0]
        revision = result.revision
      }
      return result
    },
    csv(org) {
      return handle(
        new Request(origin + '/api/results.csv?workspace=' + org, {
          headers: { cookie },
        }),
        db,
      )
    },
    pdf(id, workspace, view = 0) {
      return handle(
        new Request(
          origin +
            '/api/report?workspace=' +
            workspace +
            '&id=' +
            id +
            '&view=' +
            view,
          { headers: { cookie } },
        ),
        db,
      )
    },
  }
}
test('Two devices, QR consent, replay prevention, publication and isolated PDFs', async () => {
  const a = browser(),
    b = browser(),
    c = browser()
  await a.call(0)
  await b.call(1)
  await c.call(0)
  await a.call(0, 'profile', { name: 'Riya Shah' })
  const { token, patientId } = await a.call(0, 'show-qr')
  assert.match(token, /^HN-[0-9a-f]{32}$/)
  const scan = await b.call(1, 'scan', { token })
  assert.equal(scan.match, 'Riya Shah')
  assert.equal(scan.matchId, patientId)
  assert.equal(scan.reports.length, 0)
  assert.equal(scan.token, '')
  await b.call(1, 'visit', { token }, 400)
  const {
    visits: [{ id }],
  } = await b.call(1, 'visit', { token, consent: true })
  await c.call(2, 'scan', { token }, 422)
  assert.equal((await a.call(0)).token, '')
  await b.call(2, 'order', { id, tests: [0] }, 403)
  await b.call(1, 'order', { id, tests: [0, 0] }, 400)
  await b.call(1, 'order', {
    id,
    tests: Array.from({ length: 12 }, (_, i) => i),
  })
  await b.call(1, 'run', { id })
  assert.equal((await a.call(0)).reports.length, 4)
  await b.call(1, 'publish', { id })
  assert.equal((await a.call(0)).reports[0].id, id)
  assert.equal((await a.call(0)).reports.length, 5)
  assert.equal((await b.call(0)).reports.length, 4)
  assert.equal((await c.pdf(id, 0)).status, 404)
  assert.equal((await a.pdf(id, 1)).status, 404)
  assert.equal((await b.pdf(id, 0)).status, 404)
  const patient = await (await a.csv(0)).text()
  assert.ok(patient.includes(id))
  assert.ok(!(await (await b.csv(0)).text()).includes(id))
  assert.ok(!(await (await c.csv(0)).text()).includes(id))
  assert.equal(
    (
      await sql.query('SELECT * FROM hn_collected_results WHERE report_id=$1', [
        id,
      ])
    ).rows.length,
    12,
  )
  assert.equal(
    (await sql.query('SELECT * FROM hn_measurements WHERE report_id=$1', [id]))
      .rows.length,
    24,
  )
  const pdf = await a.pdf(id, 0)
  assert.match(pdf.headers.get('content-disposition'), /^attachment/)
  assert.equal(
    (await PDFDocument.load(await pdf.arrayBuffer())).getPageCount(),
    1,
  )
  assert.match(
    (await b.pdf(id, 1, 1)).headers.get('content-disposition'),
    /^inline/,
  )
})
test('Single browser QR, revocation, rotation, walk-in isolation, reset and logout', async () => {
  const u = browser()
  await u.call(0)
  const old = await u.call(0, 'show-qr')
  await u.call(0, 'revoke')
  assert.equal((await u.call(0, 'show-qr')).token, '')
  await u.call(1, 'scan', { token: old.token }, 422)
  const { token } = await u.call(0, 'rotate')
  await u.call(2, 'scan', { token })
  const checkIn = await u.call(2, 'visit', { token, consent: true })
  const id = checkIn.visits[0].id
  await u.call(2, 'order', { id, tests: [4] })
  await u.call(2, 'run', { id })
  await u.call(2, 'publish', { id })
  assert.equal((await u.call(0)).reports[0].id, id)
  const walk = await u.call(1, 'register', { name: 'Demo Walkin' })
  const w = walk.visits[0].id
  await u.call(1, 'order', { id: w, tests: [3] })
  await u.call(1, 'run', { id: w })
  await u.call(1, 'publish', { id: w })
  assert.equal((await u.pdf(w, 0)).status, 404)
  assert.equal((await u.call(0, 'test', { tests: [1, 2] })).reports.length, 6)
  assert.equal((await u.call(0, 'reset')).reports.length, 4)
  await u.call(0, 'logout')
  assert.equal((await u.pdf('HN-3812', 0)).status, 401)
})
test('Stale updates and cross-site writes cannot change the workspace', async () => {
  const u = browser()
  const { revision } = await u.call(0)
  await u.call(0, 'profile', { name: 'Demo Patient' })
  await u.call(0, 'profile', { name: 'Old Name', revision }, 409)
  assert.equal((await u.call(0)).name, 'Demo Patient')
  assert.equal(
    (
      await handle(
        new Request(origin + '/api/workspace', {
          method: 'POST',
          headers: { origin: 'https://other.example' },
        }),
        db,
      )
    ).status,
    403,
  )
})

test('Database views, scoped CSV, spreadsheet safety, reset and deletion', async () => {
  const u = browser()
  assert.equal((await u.csv(0)).status, 401)
  const { patientId } = await u.call(0)
  assert.equal((await u.csv(99)).status, 400)
  await u.call(0, 'profile', { name: '=SUM(1,2)' })
  const record = await u.call(0, 'test', { tests: [1, 4, 9] })
  const rid = record.reports[0].id
  const csv = await u.csv(0)
  assert.match(csv.headers.get('content-type'), /^text\/csv/)
  const text = await csv.text()
  assert.ok(text.includes('"\'=SUM(1,2)"'))
  assert.equal(text.split('\r\n').filter((row) => row.includes(rid)).length, 3)
  const profile = await sql.query(
    'SELECT * FROM hn_profiles WHERE patient_id=$1',
    [patientId],
  )
  const wid = profile.rows[0].workspace_id
  assert.equal(profile.rows[0].display_name, '=SUM(1,2)')
  const results = await sql.query(
    'SELECT * FROM hn_collected_results WHERE workspace_id=$1',
    [wid],
  )
  assert.equal(results.rows.length, 3)
  assert.equal(
    results.rows.find((r) => r.measurement === 'Blood pressure').unit,
    'mmHg',
  )
  assert.equal(
    (await sql.query('SELECT * FROM hn_activity WHERE workspace_id=$1', [wid]))
      .rows.length,
    2,
  )
  await u.call(0, 'reset')
  assert.equal(
    (
      await sql.query(
        'SELECT * FROM hn_collected_results WHERE workspace_id=$1',
        [wid],
      )
    ).rows.length,
    0,
  )
  await u.call(0, 'logout')
  assert.equal(
    (await sql.query('SELECT * FROM hn_reports WHERE workspace_id=$1', [wid]))
      .rows.length,
    0,
  )
})

test('Existing Blobs sessions import once and do not return after logout', async () => {
  const { seed } = await import('../app/model.ts')
  const { hash } = await import('../server/database.ts')
  const secret = 'a'.repeat(64),
    cookie = '__Host-hn_demo=' + secret
  const old = {
    ...seed(Date.now()),
    name: 'Legacy demo',
    patientId: 'HN-OLD',
    pending: [],
    outbound: [],
    incoming: [],
    revoked: false,
  }
  await legacy.setJSON('demo/' + hash(secret), old)
  const user = browser(cookie)
  assert.equal((await user.call(0)).name, 'Legacy demo')
  await user.call(0, 'profile', { name: 'New demo' })
  assert.equal((await browser(cookie).call(0)).name, 'New demo')
  await user.call(0, 'logout')
  assert.equal((await browser(cookie).csv(0)).status, 401)
  assert.notEqual((await browser(cookie).call(0)).name, 'Legacy demo')
})

test('A conflict rolls back both workspace changes including QR consumption', async () => {
  const { Records } = await import('../server/database.ts')
  const u = browser()
  await u.call(0)
  const { token } = await u.call(0, 'show-qr')
  const response = await db.transaction(async (tx) => {
    const store = new Records(tx)
    const key = await store.lookup(token)
    const state = await store.read(key)
    state.token = ''
    assert.equal(await store.save(key, state, state.revision), true)
    assert.equal(await store.lookup(token), null)
    return new Response(null, { status: 409 })
  })
  assert.equal(response.status, 409)
  assert.equal((await u.call(0)).token, token)
})
