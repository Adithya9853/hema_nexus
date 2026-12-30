import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { localDatabase } from '../server/local.mjs'
import { handle } from '../server/api.ts'
import { TOTP, Secret } from 'otpauth'
import { PDFDocument } from 'pdf-lib'
import { randomBytes } from 'node:crypto'
import jpeg from 'jpeg-js'
import { writeFile } from 'node:fs/promises'
let sql, db, owner
const origin = 'https://example.test'
before(async () => {
  ;({ db, sql } = await localDatabase())
})
after(async () => {
  await sql.close()
})
function client() {
  let cookie = '',
    revision
  const ip = randomBytes(6).toString('hex')
  return {
    async send(path, body, status = 200, otherOrigin = origin) {
      const response = await handle(
        new Request(origin + '/api/' + path, {
          method: body ? 'POST' : 'GET',
          headers: {
            cookie,
            origin: otherOrigin,
            'content-type': 'application/json',
          },
          body: body ? JSON.stringify(body) : undefined,
        }),
        db,
        { ip, owner },
      )
      if (response.headers.has('set-cookie'))
        cookie = response.headers.get('set-cookie').split(';')[0]
      if (response.headers.get('content-type').includes('application/json')) {
        const result = await response.json()
        assert.equal(
          response.status,
          status,
          [path, body?.action, result.error].join(' '),
        )
        if (result.revision != null) revision = result.revision
        return result
      }
      assert.equal(response.status, status)
      return response
    },
    call(org, action = 'load', args = {}, status = 200) {
      return this.send('workspace', { action, org, revision, ...args }, status)
    },
  }
}
async function enroll(role, username, app = client()) {
  const password = randomBytes(20).toString('hex')
  const secret = new Secret({ size: 20 }),
    otp = new TOTP({ secret }).generate()
  const form = { username, role, password, otp }
  const { id, recovery } = await app.send('auth', {
    ...form,
    name: 'Test ' + username,
    action: 'signup',
    factor: role ? secret.base32 : '',
  })
  return {
    app,
    form,
    id,
    recovery,
    login: () => app.send('auth', { ...form, action: 'signin' }),
  }
}
test('Roles, owner enrollment, staff approval, consent, repeat QR, publishing, PDF with photo, logout and suspension', async () => {
  const p = await enroll(0, 'alice'),
    h = await enroll(1, 'clinic'),
    lab = await enroll(2, 'center'),
    admin = await enroll(3, 'owner'),
    other = await enroll(0, 'other')
  const u = p.app,
    f = h.app,
    m = admin.app
  await client().call(0, 'load', {}, 401)
  await m.send('auth', { ...admin.form, action: 'signin', otp: 'invalid' }, 401)
  assert.ok((await admin.login()).pending)
  owner = admin.id
  await sql.query('UPDATE hn_accounts SET last_step=NULL WHERE account_id=$1', [
    owner,
  ])
  assert.equal((await admin.login()).account.role, 3)
  await admin.app.send('auth', { ...admin.form, action: 'signin' }, 401)
  await p.login()
  await other.login()
  assert.ok((await h.login()).pending)
  await f.call(1, 'load', {}, 401)
  await u.send('admin', { action: 'list', view: 'accounts' }, 403)
  await u.call(1, 'load', {}, 403)
  await u.call(0, 'load', {}, 200)
  const one = await u.call(0, 'profile', {
    name: 'Fictional Patient',
    dob: '2000-02-28',
    sex: 'Female',
  })
  const { token } = one
  const jpegBytes = jpeg.encode(
    { width: 448, height: 448, data: Buffer.alloc(448 * 448 * 4, 128) },
    85,
  ).data
  await u.send('photo', {
    photo: 'data:image/jpeg;base64,' + jpegBytes.toString('base64'),
  })
  await u.send('photo', { photo: 'not an image' }, 400)
  await u.call(0, 'test', { tests: [3] })
  for (const view of ['accounts', 'results', 'reports', 'activity', 'visits'])
    assert.ok(
      Array.isArray((await m.send('admin', { action: 'list', view })).rows),
    )
  for (const facility of [h, lab]) {
    const a = facility.app,
      org = facility.form.role
    await m.send('admin', {
      action: 'manage',
      target: facility.id,
      command: 'approve',
    })
    await sql.query(
      'UPDATE hn_accounts SET last_step=NULL WHERE account_id=$1',
      [facility.id],
    )
    await facility.login()
    await a.call(org)
    await a.call(org, 'scan', { token }, 422)
    const { pin } = await u.call(0, 'pin')
    const match = await a.call(org, 'scan', { token, pin })
    assert.equal(match.match, 'Fictional Patient')
    assert.equal(match.shared.length, org)
    await a.call(org, 'scan', { token, pin }, 422)
    await a.call(org, 'visit', { token, consent: false }, 400)
    const id = (await a.call(org, 'visit', { token, consent: true })).visits[0]
      .id
    await a.call(org, 'visit', { token, consent: true }, 422)
    await a.call(org, 'order', {
      id,
      tests: Array.from({ length: 12 }, (_, i) => i),
    })
    await a.call(org, 'run', { id })
    await a.call(org, 'publish', { id })
    const after = await u.call(0)
    assert.equal(after.token, token)
    assert.equal(after.reports[0].id, id)
    const path = 'report?workspace=0&id=' + id
    await other.app.call(0)
    await other.app.send(path, null, 404)
    const pdf = await (await u.send(path)).arrayBuffer()
    assert.equal((await PDFDocument.load(pdf)).getPageCount(), 1)
    if (process.env.SAMPLE_PDF)
      await writeFile(process.env.SAMPLE_PDF, new Uint8Array(pdf))
    assert.match(
      await (await u.send('results.csv?workspace=0')).text(),
      new RegExp(id),
    )
  }
  await m.send('admin', { action: 'manage', command: 'block', target: h.id })
  await f.call(1, 'load', {}, 401)
  await u.call(0, 'revoke')
  assert.notEqual((await u.call(0, 'rotate')).token, token)
  await u.send('auth', { action: 'logout' })
  await u.call(0, 'load', {}, 401)
  await p.login()
  assert.equal((await u.call(0)).reports.length, 3)
})
test('Recovery rotates the key and revokes previous sessions', async () => {
  const p = await enroll(0, 'recoverme')
  await p.login()
  const form = {
    ...p.form,
    action: 'recover',
    password: randomBytes(20).toString('hex'),
    recovery: p.recovery,
  }
  const c = client(),
    renewed = await c.send('auth', form)
  assert.notEqual(renewed.recovery, p.recovery)
  await c.send('auth', form, 401)
  await p.app.call(0, 'load', {}, 401)
  await c.send('auth', { ...form, action: 'signin' })
  await c.call(0)
})
test('Cross-site requests, stale updates, walk-in and wrong-role restrictions', async () => {
  const p = await enroll(0, 'security')
  await p.login()
  await p.app.call(0)
  await p.app.call(0, 'profile', { revision: 0, name: 'Other' }, 409)
  await p.app.call(0, 'register', { name: 'Fake' }, 400)
  await p.app.send(
    'workspace',
    { action: 'load', org: 0 },
    403,
    'https://unrelated.example',
  )
  await p.app.send('results.csv?workspace=1', null, 404)
})
test('Repeated failed authentication attempts remain rate limited', async () => {
  const c = client()
  for (let i = 0; i < 13; i++)
    await c.send(
      'auth',
      { action: 'signin', username: 'throttle', role: 0, password: 'wrong' },
      i === 12 ? 429 : 401,
    )
})
test('An idle session expires even when the account screen checks its status', async () => {
  const p = await enroll(0, 'inactive')
  await p.login()
  await sql.query(
    "UPDATE hn_sessions SET seen_at=now()-interval '26 minutes' WHERE account_id=$1",
    [p.id],
  )
  assert.equal((await p.app.send('auth', { action: 'me' })).account.id, p.id)
  await sql.query(
    "UPDATE hn_sessions SET seen_at=seen_at-interval '5 minutes' WHERE account_id=$1",
    [p.id],
  )
  await p.app.call(0, 'load', {}, 401)
})
test('Consent expires, replacement invalidates access and a walk-in stays with the facility', async () => {
  const p = await enroll(0, 'cardholder'),
    f = await enroll(1, 'stafftest')
  await sql.query(
    "UPDATE hn_accounts SET status='active' WHERE account_id=$1",
    [f.id],
  )
  await f.login()
  await p.login()
  const { token } = await p.app.call(0)
  await f.app.call(1)
  let { pin } = await p.app.call(0, 'pin')
  await sql.query(
    "UPDATE hn_workspaces SET state=jsonb_set(state,'{pinUntil}','1') WHERE session_key=$1",
    ['account/' + p.id],
  )
  await f.app.call(1, 'scan', { token, pin }, 422)
  pin = (await p.app.call(0, 'pin')).pin
  await f.app.call(1, 'scan', { token, pin })
  await p.app.call(0)
  await p.app.call(0, 'rotate')
  await f.app.call(1, 'visit', { token, consent: true }, 422)
  const {
    visits: [{ id }],
  } = await f.app.call(1, 'register', { name: 'Test walk-in' })
  await f.app.call(1, 'order', { id, tests: [1, 2] })
  await f.app.call(1, 'run', { id })
  await f.app.call(1, 'publish', { id })
  assert.equal((await p.app.call(0)).reports.length, 0)
  await p.app.send('report?workspace=0&id=' + id, null, 404)
})
test('Repeated PDF renders embed each portrait from the start of its own JPEG', async () => {
  const { render } = await import('../server/pdf.ts')
  for (let i = 1; i <= 12; i++) {
    const bytes = jpeg.encode(
      { width: 448, height: 448, data: Buffer.alloc(448 * 448 * 4, 16 * i) },
      88,
    ).data
    const pdf = await render(
      {
        id: 'self-' + i,
        who: 'Example',
        org: 0,
        at: Date.now(),
        values: { 1: '120/80' },
        name: 'Test',
      },
      'UTC',
      { photo: 'data:image/jpeg;base64,' + bytes.toString('base64') },
    )
    assert.ok(Buffer.from(pdf).includes(bytes))
  }
})
