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
    async send(path, body, status = 200, otherOrigin = origin, extra = {}) {
      const response = await handle(
        new Request(origin + '/api/' + path, {
          method: body ? 'POST' : 'GET',
          headers: {
            cookie,
            ...extra,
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
      if (response.headers.get('content-type')?.includes('application/json')) {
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
    updates(id, status = 200) {
      return this.send('workspace?revision=' + revision, null, status, origin, {
        'x-hn-account': id,
      })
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
    const token = facility === lab ? one.patientId : one.token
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
    assert.match(pin, /^\d{4}$/)
    const match = await a.call(org, 'scan', { token, pin })
    assert.equal(match.match, 'Fictional Patient')
    assert.equal(match.shared.length, org)
    await a.call(org, 'scan', { token, pin }, 422)
    await a.call(org, 'visit', { token, consent: false }, 400)
    const id = (await a.call(org, 'visit', { token, consent: true })).visits[0]
      .id
    await a.call(org, 'visit', { token, consent: true }, 422)
    await a.call(org, 'order', { id, tests: [6] }, 400)
    await a.call(org, 'order', {
      id,
      tests: Array.from({ length: 12 }, (_, i) => i).filter((i) => i !== 6),
    })
    await a.call(org, 'run', { id })
    const before = await u.updates(p.id)
    assert.ok(!before.reports.some((r) => r.id === id))
    const idle = await u.updates(p.id, 204)
    assert.equal(idle.headers.get('cache-control'), 'private, no-store')
    await a.updates(facility.id, 403)
    await other.app.updates(p.id, 403)
    await a.call(org, 'publish', { id })
    const after = await u.updates(p.id)
    assert.equal(after.reports.filter((r) => r.id === id).length, 1)
    assert.ok(after.logs.some((l) => l.title.startsWith('New report from ')))
    await u.updates(p.id, 204)
    assert.equal((await other.app.call(0)).reports.length, 0)
    assert.equal(after.token, one.token)
    assert.equal(after.reports[0].sex, 'Female')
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
  await lab.app.call(2, 'scan', { token: one.patientId, pin: '1234' }, 422)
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

test('Owner patient view and all-report PDF isolate same-name patients and include only linked records', async () => {
  const admin = await enroll(3, 'chartowner'),
    p = await enroll(0, 'firstcase'),
    other = await enroll(0, 'secondcase'),
    f = await enroll(2, 'chartlab')
  owner = admin.id
  await admin.login()
  const m = admin.app
  await m.send('admin', { action: 'manage', command: 'approve', target: f.id })
  await f.login()
  const staff = f.app
  await staff.call(2)
  for (const user of [p, other]) {
    await user.login()
    await user.app.call(0)
    await user.app.call(0, 'profile', {
      name: 'Same Name',
      dob: '2000-02-28',
      sex: 'Female',
    })
  }
  const { patientId, token } = await p.app.call(0)
  const view = { action: 'patient', patientId }
  const all = { action: 'patient-pdf', patientId, reportId: 'all' }
  for (const request of [view, all]) {
    await client().send('admin', request, 401)
    await p.app.send('admin', request, 403)
    await staff.send('admin', request, 403)
    await m.send('admin', { ...request, patientId: 'invalid' }, 404)
  }
  assert.equal((await m.send('admin', view)).reports.length, 0)
  await m.send('admin', all, 404)
  await m.send('admin', { action: 'patient-pdf', patientId }, 400)
  const otherTest = await other.app.call(0, 'test', { tests: [0] })
  await m.send('admin', { ...all, reportId: otherTest.reports[0].id }, 404)
  await staff.call(2, 'register', { name: 'Same Name' })
  const self = await p.app.call(0, 'test', { tests: [1, 3] })
  const { pin } = await p.app.call(0, 'pin')
  await staff.call(2, 'scan', { token, pin })
  const id = (await staff.call(2, 'visit', { token, consent: true })).visits[0]
    .id
  await staff.call(2, 'order', { id, tests: [1, 3, 4] })
  await staff.call(2, 'run', { id })
  const first = await m.send('admin', view)
  assert.equal(first.person.name, 'Same Name')
  assert.equal(first.person.dob, '2000-02-28')
  assert.equal(first.login, 'firstcase')
  assert.equal(first.visits.length, 1)
  assert.equal(first.visits[0].facility, 'Test chartlab')
  assert.equal(first.visits[0].status, 'Review')
  assert.ok(!('values' in first.visits[0]))
  assert.equal(first.reports.length, 1)
  assert.ok(!JSON.stringify(first).includes(token))
  await staff.call(2, 'publish', { id })
  const final = await m.send('admin', view)
  assert.equal(final.visits[0].status, 'Published')
  assert.deepEqual(
    final.reports.map((r) => r.id),
    [id, self.reports[0].id],
  )
  assert.equal(Object.keys(final.reports[0].values).length, 3)
  for (const reportId of ['all', id, self.reports[0].id]) {
    const res = await m.send('admin', { ...all, reportId })
    assert.equal(res.headers.get('content-type'), 'application/pdf')
    assert.match(res.headers.get('cache-control'), /no-store/)
    assert.equal(
      (await PDFDocument.load(await res.arrayBuffer())).getPageCount(),
      reportId === 'all' ? 2 : 1,
    )
  }
  const events = (
    await m.send('admin', {
      action: 'list',
      view: 'activity',
      search: 'firstcase',
    })
  ).rows
  assert.ok(events.some((e) => e.event === 'Viewed patient record'))
  assert.ok(events.some((e) => e.event === 'Downloaded all reports (2)'))
})

test('Facility records are owner-only and scoped per account, with linked patients and distinct walk-ins', async () => {
  const admin = await enroll(3, 'orgowner'),
    p = await enroll(0, 'patientorg')
  owner = admin.id
  await admin.login()
  await p.login()
  const m = admin.app
  const { token, patientId } = await p.app.call(0)
  await p.app.call(0, 'test', { tests: [0] })
  await p.app.call(0, 'facility-profile', { details: {} }, 400)
  const blocked = await enroll(1, 'unapproved')
  const empty = await m.send('admin', {
    action: 'facility',
    facilityId: blocked.id,
  })
  assert.equal(empty.facility.status, 'pending')
  assert.equal(empty.visits.length, 0)
  await m.send('admin', { action: 'facility', facilityId: p.id }, 404)
  let previous = ''
  for (const [org, login] of [
    [1, 'facilityone'],
    [1, 'facilitytwo'],
    [2, 'labthree'],
  ]) {
    const f = await enroll(org, login)
    const view = { action: 'facility', facilityId: f.id },
      pdf = { ...view, action: 'facility-pdf', reportId: 'all' }
    await m.send('admin', {
      action: 'manage',
      target: f.id,
      command: 'approve',
    })
    await f.login()
    await f.app.call(org)
    for (const req of [view, pdf]) {
      await client().send('admin', req, 401)
      await f.app.send('admin', req, 403)
      await p.app.send('admin', req, 403)
    }
    await m.send('admin', pdf, 404)
    await f.app.call(
      org,
      'facility-profile',
      { details: { email: 'wrong' } },
      400,
    )
    await f.app.call(org, 'facility-profile', {
      details: {
        contact: 'Test',
        email: 'lab@example.test',
        address: 'Example city',
        role: 'admin',
      },
    })
    const { pin } = await p.app.call(0, 'pin')
    await f.app.call(org, 'scan', { pin, token })
    const id = (await f.app.call(org, 'visit', { token, consent: true }))
      .visits[0].id
    await f.app.call(org, 'order', { id, tests: [2, 3] })
    await f.app.call(org, 'run', { id })
    const review = await m.send('admin', view)
    assert.equal(review.facility.role, org)
    assert.equal(review.facility.details.contact, 'Test')
    assert.ok(!('role' in review.facility.details))
    assert.equal(review.visits[0].patient_id, patientId)
    assert.equal(review.reports.length, 0)
    assert.ok(!('values' in review.visits[0]))
    await f.app.call(org, 'publish', { id })
    await p.app.call(0)
    const walk = (
      await f.app.call(org, 'register', { name: 'Test patientorg' })
    ).visits[0].id
    await f.app.call(org, 'order', { id: walk, tests: [1] })
    await f.app.call(org, 'run', { id: walk })
    await f.app.call(org, 'publish', { id: walk })
    const detail = await m.send('admin', view)
    assert.equal(detail.visits.length, 2)
    assert.equal(detail.visits[0].patient_id, null)
    assert.deepEqual(
      detail.reports.map((r) => r.id),
      [walk, id],
    )
    assert.ok(!JSON.stringify(detail).includes(token))
    if (previous) await m.send('admin', { ...pdf, reportId: previous }, 404)
    previous = id
    for (const reportId of [walk, id, 'all']) {
      const res = await m.send('admin', { ...pdf, reportId })
      const bytes = await res.arrayBuffer()
      const doc = await PDFDocument.load(bytes)
      assert.equal(doc.getPageCount(), reportId === 'all' ? 2 : 1)
      assert.match(res.headers.get('cache-control'), /no-store/)
      if (process.env.FACILITY_PDF && reportId === 'all')
        await writeFile(process.env.FACILITY_PDF, new Uint8Array(bytes))
    }
    for (const v of ['visits', 'reports', 'results']) {
      const { rows } = await m.send('admin', {
        action: 'list',
        view: v,
        search: login,
      })
      assert.ok(rows.length && rows.every((r) => r.facility_id === f.id))
    }
  }
})

test('Four-digit sharing PIN has three attempts across facilities, QR and barcode', async () => {
  const p = await enroll(0, 'pinpatient')
  const h = await enroll(1, 'pinhospital')
  const l = await enroll(2, 'pincentre')
  for (const f of [h, l]) {
    await sql.query(
      "UPDATE hn_accounts SET status='active' WHERE account_id=$1",
      [f.id],
    )
    await f.login()
    await f.app.call(f.form.role)
  }
  await p.login()
  const { token, patientId } = await p.app.call(0)
  const { pin } = await p.app.call(0, 'pin')
  assert.match(pin, /^\d{4}$/)
  const wrong = pin === '0000' ? '0001' : '0000'
  await h.app.call(1, 'scan', { token, pin: wrong }, 422)
  await l.app.call(2, 'scan', { token: patientId, pin: wrong }, 422)
  await h.app.call(1, 'scan', { token: patientId, pin: wrong }, 422)
  await l.app.call(2, 'scan', { token, pin }, 422)
  const next = await p.app.call(0, 'pin')
  for (const invalid of ['123', '12345678', '123a', 1234])
    await l.app.call(2, 'scan', { token, pin: invalid }, 422)
  const result = await l.app.call(2, 'scan', {
    token: patientId,
    pin: next.pin,
  })
  assert.equal(result.matchId, patientId)
  await h.app.call(1, 'scan', { token, pin: next.pin }, 422)
})

test('Background report checks require the same active patient and do not prolong idle sessions', async () => {
  const p = await enroll(0, 'patientupdates')
  await client().updates(p.id, 401)
  await p.login()
  await p.app.call(0)
  await p.app.send('workspace?revision=0', null, 403)
  await sql.query(
    "UPDATE hn_sessions SET seen_at=now()-interval '26 minutes' WHERE account_id=$1",
    [p.id],
  )
  await p.app.updates(p.id, 204)
  await sql.query(
    "UPDATE hn_sessions SET seen_at=seen_at-interval '5 minutes' WHERE account_id=$1",
    [p.id],
  )
  await p.app.updates(p.id, 401)
})
