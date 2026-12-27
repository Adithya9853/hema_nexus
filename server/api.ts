import type { Store } from '@netlify/blobs'
import { createHash, randomBytes } from 'node:crypto'
import {
  seed,
  simulate,
  names,
  roles,
  type Data,
  type Report,
} from '../app/model.ts'
import { render } from './pdf.ts'

type Link = { staff: string; id: string; at: number; org: number }
type Workspace = Data & {
  pending: Link[]
  outbound: string[]
  incoming: string[]
  revoked: boolean
}
const id = (bytes = 16) => randomBytes(bytes).toString('hex')
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const init = (now: number): Workspace => ({
  ...seed(now),
  patientId: 'HN-' + id(4).toUpperCase(),
  pending: [],
  outbound: [],
  incoming: [],
  revoked: false,
})
const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
}
const error = (message: string, status = 400) =>
  Response.json({ error: message }, { status, headers })
const conflict = () =>
  error(
    'Updated on another screen. Check the latest information and try again.',
    409,
  )
const invalid = () =>
  error(
    'This QR code is invalid, expired or already used. Ask for a new one.',
    422,
  )
const read = (db: Store, key: string) =>
  db.getWithMetadata(key, { type: 'json' })
async function write(db: Store, key: string, d: Workspace, etag?: string) {
  d.logs = d.logs.slice(0, 200)
  const result = await db.setJSON(
    key,
    d,
    etag ? { onlyIfMatch: etag } : { onlyIfNew: true },
  )
  return result.modified
}
function log(d: Workspace, org: number, title: string) {
  d.logs.unshift({ at: Date.now(), org, title })
}
function visible(d: Workspace, r: Report, org: number) {
  return org
    ? r.org === org && !d.incoming.includes(r.id)
    : r.org === 0 || (r.id.startsWith('V-') && !d.outbound.includes(r.id))
}
// A patient has a reference to one specific visit. Never return the other
// workspace's key, queue or full set of reports to a browser.
async function collect(db: Store, d: Workspace, now: number) {
  const pending: Link[] = []
  for (const link of d.pending) {
    if (now - link.at > 7 * 86400000) {
      log(d, link.org, 'QR visit ' + link.id + ' · Expired')
      continue
    }
    const staff: Workspace | null = await db.get(link.staff, { type: 'json' })
    const report = staff?.reports.find(
      (r) => r.id === link.id && r.org === link.org,
    )
    const visit = staff?.visits.find(
      (v) => v.id === link.id && v.org === link.org,
    )
    if (report && visit?.status === 'Published') {
      d.incoming.push(report.id)
      d.reports.unshift(report)
      log(d, link.org, 'QR visit ' + link.id + ' · Report available')
    } else if (
      visit?.status === 'Rejected' ||
      (!visit && now - link.at > 60000)
    ) {
      log(d, link.org, 'QR visit ' + link.id + ' · Closed')
    } else pending.push(link)
  }
  if (pending.length === d.pending.length) return false
  d.pending = pending
  d.reports.sort((a, b) => b.at - a.at)
  return true
}
async function pdf(url: URL, d: Workspace) {
  const q = url.searchParams
  if (!['0', '1', '2'].includes(q.get('workspace') || ''))
    return error('Select a workspace.')
  const r = d.reports.find(
    (r) => r.id === q.get('id') && visible(d, r, Number(q.get('workspace'))),
  )
  if (!r) return error('Report unavailable. Refresh the reports list.', 404)
  const bytes = await render(r, q.get('tz') || 'UTC')
  const disposition = q.get('view') === '1' ? 'inline' : 'attachment'
  return new Response(new Uint8Array(bytes), {
    headers: {
      ...headers,
      'Content-Type': 'application/pdf',
      'Content-Disposition':
        disposition + '; filename="Hema-Nexus-' + r.id + '.pdf"',
    },
  })
}
export async function handle(req: Request, db: Store) {
  try {
    return await dispatch(req, db)
  } catch {
    return error(
      'The demo service is temporarily unavailable. Please retry.',
      503,
    )
  }
}
async function dispatch(req: Request, db: Store) {
  const url = new URL(req.url),
    now = Date.now()
  if (
    req.headers.get('sec-fetch-site') === 'cross-site' ||
    (req.headers.get('origin') && req.headers.get('origin') !== url.origin)
  )
    return error('Open the app directly.', 403)
  const cookie = url.protocol === 'https:' ? '__Host-hn_demo' : 'hn_demo'
  const saved = req.headers
    .get('cookie')
    ?.split(/; */)
    .find((s) => s.startsWith(cookie + '='))
    ?.slice(cookie.length + 1)
  const existing = saved && /^[a-f0-9]{64}$/.test(saved)
  const secret = existing ? saved! : id(32)
  const key = 'demo/' + hash(secret)
  const cookieValue = (seconds: number) =>
    cookie +
    '=' +
    secret +
    '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
    seconds +
    (url.protocol === 'https:' ? '; Secure' : '')
  if (url.pathname === '/api/report' && req.method === 'GET') {
    const d: Workspace | null = existing
      ? await db.get(key, { type: 'json' })
      : null
    return d ? pdf(url, d) : error('Open your demo workspace first.', 401)
  }
  if (url.pathname !== '/api/workspace' || req.method !== 'POST')
    return error('Unavailable.', 404)
  if (!req.headers.get('content-type')?.startsWith('application/json'))
    return error('JSON required.', 415)
  const raw = await req.text()
  if (raw.length > 4096) return error('Request too large.', 413)
  let b
  try {
    b = JSON.parse(raw)
  } catch {
    return error('Invalid request.')
  }
  const a = b?.action,
    org = b?.org
  if (![0, 1, 2].includes(org)) return error('Select a workspace.')
  if (!existing && a !== 'load')
    return error('Allow cookies and reload the demo.', 401)
  const row = existing ? await read(db, key) : null
  if (!row && a !== 'load')
    return error('Your session ended. Reload the page.', 401)
  const d: Workspace = row?.data ?? init(now)
  const oldToken = d.token
  let changed = !row,
    match = '',
    matchId = ''
  if (a === 'logout') {
    await db.delete(key)
    if (oldToken) await db.delete('qr/' + hash(oldToken))
    return Response.json(
      { done: true },
      { headers: { ...headers, 'Set-Cookie': cookieValue(0) } },
    )
  }
  if (a !== 'load' && a !== 'show-qr' && b.revision !== d.revision)
    return conflict()
  const mint = () => {
    d.token = 'HN-' + id()
    d.expires = now + 900000
    d.revoked = false
  }
  const alias = typeof b.name === 'string' ? b.name.trim() : ''
  const validName =
    alias.length >= 2 && alias.length <= 41 && !/[\x00-\x1F]/.test(alias)
  const tests: number[] = b.tests
  const valid =
    Array.isArray(tests) &&
    tests.length &&
    new Set(tests).size === tests.length &&
    tests.every((i) => Number.isInteger(i) && i >= 0 && i < names.length)
  function report(
    indices: number[],
    who: string,
    values: Record<number, string>,
    rid: string,
  ) {
    d.reports.unshift({
      id: rid,
      who,
      org,
      values,
      at: now,
      demo: true,
      name: indices.length === 1 ? names[indices[0]] + ' test' : 'Health panel',
    })
  }
  if (a === 'load') {
    if (!org && d.pending.length && (await collect(db, d, now))) changed = true
  } else if (a === 'show-qr' && !org) {
    if (!d.revoked && (!d.token || d.expires <= now)) {
      mint()
      changed = true
    }
  } else {
    changed = true
    if (a === 'read') d.read = now
    else if (!org) {
      if (a === 'reset') Object.assign(d, init(now), { revision: d.revision })
      else if (a === 'rotate' || a === 'revoke') {
        if (a === 'rotate') mint()
        else {
          d.revoked = true
          d.token = ''
          d.expires = 0
        }
        log(d, 0, a === 'rotate' ? 'New QR code issued' : 'QR code revoked')
      } else if (a === 'profile' && validName) {
        d.name = alias
        log(d, 0, 'Display name updated')
      } else if (a === 'test' && valid) {
        report(tests, d.name, simulate(tests), 'HN-' + id(5))
        log(d, 0, 'Simulated report available')
      } else return error('Check the name or selected tests.')
    } else if (a === 'scan' || a === 'visit') {
      if (typeof b.token !== 'string' || !/^HN-[a-f0-9]{32}$/.test(b.token))
        return invalid()
      const target = await db.get('qr/' + hash(b.token), { type: 'text' })
      if (!target) return invalid()
      const remote = target !== key
      const patientRow = remote ? await read(db, target) : row
      const patient: Workspace = remote ? patientRow?.data : d
      if (!patient || patient.token !== b.token || now >= patient.expires)
        return invalid()
      if (
        patient.logs.filter(
          (l) => l.at > now - 60000 && l.title.startsWith('QR checked'),
        ).length >= 15
      )
        return error('Try again in a minute.', 429)
      if (a === 'scan') {
        match = patient.name
        matchId = patient.patientId!
        log(patient, org, 'QR checked by ' + roles[org])
        if (remote) log(d, org, 'QR check completed')
      } else {
        if (b.consent !== true) return error('Confirm patient consent.')
        if (
          d.visits.some(
            (v) =>
              v.org === org &&
              v.who === patient.name &&
              v.id.startsWith('V-') &&
              !['Published', 'Rejected'].includes(v.status) &&
              !remote &&
              !d.outbound.includes(v.id),
          )
        )
          return error('An open visit already exists in this queue.')
        if (remote && patient.pending.length >= 8)
          return error('Refresh the patient reports or close a pending visit.')
        const visitId = 'V-' + id(6)
        d.visits.unshift({
          id: visitId,
          who: patient.name,
          org,
          at: now,
          tests: [],
          status: 'Waiting',
        })
        patient.token = ''
        patient.expires = 0
        log(patient, org, roles[org] + ' opened a QR visit')
        if (remote) {
          patient.pending.push({ staff: key, id: visitId, at: now, org })
          d.outbound.push(visitId)
          log(d, org, 'QR visit opened')
        }
      }
      // Consume a cross-device code on the issuing record before adding a visit.
      // A simultaneous scan from another browser cannot reuse it.
      if (remote) {
        patient.revision++
        if (!(await write(db, target, patient, patientRow!.etag)))
          return conflict()
        if (a === 'visit') await db.delete('qr/' + hash(b.token))
      }
    } else if (a === 'register' && validName) {
      d.visits.unshift({
        id: 'W-' + id(6),
        who: alias,
        org,
        at: now,
        tests: [],
        status: 'Waiting',
      })
      log(d, org, 'Demo walk-in registered')
    } else {
      const v = d.visits.find((v) => v.id === b.id && v.org === org)
      if (!v) return error('Visit unavailable.', 403)
      if (a === 'order' && v.status === 'Waiting' && valid) {
        v.tests = tests
        v.status = 'Ordered'
      } else if (a === 'run' && v.status === 'Ordered') {
        v.values = simulate(v.tests)
        v.status = 'Review'
      } else if (
        a === 'reject' &&
        ['Waiting', 'Ordered', 'Review'].includes(v.status)
      )
        v.status = 'Rejected'
      else if (a === 'publish' && v.status === 'Review' && v.values) {
        report(v.tests, v.who, v.values, v.id)
        v.status = 'Published'
      } else return error('This action is unavailable for this visit.')
      log(d, org, roles[org] + ' · ' + v.id + ' · ' + v.status)
    }
  }
  if (changed) {
    d.revision++
    if (d.token && oldToken !== d.token)
      await db.set('qr/' + hash(d.token), key)
    if (!(await write(db, key, d, row?.etag))) return conflict()
    if (oldToken && oldToken !== d.token)
      await db.delete('qr/' + hash(oldToken))
  }
  return Response.json(
    {
      name: org ? '' : d.name,
      patientId: org ? '' : d.patientId,
      anchor: d.anchor,
      token: org ? '' : d.token,
      expires: org ? 0 : d.expires,
      read: d.read,
      revision: d.revision,
      serverTime: now,
      match,
      matchId,
      visits: d.visits.filter((v) => v.org === org),
      reports: d.reports.filter((r) => visible(d, r, org)),
      logs: d.logs.filter((l) =>
        org
          ? l.org === org
          : !l.org ||
            l.title.includes('QR') ||
            (l.title.includes('V-') &&
              !d.outbound.some((vid) => l.title.includes(vid))),
      ),
    },
    { headers: { ...headers, 'Set-Cookie': cookieValue(2592000) } },
  )
}
