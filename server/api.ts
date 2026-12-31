import { ageAt, type Demographics } from '../app/reference.ts'
import { isPatientCode } from '../app/barcode.ts'
import {
  Records,
  ConcurrentUpdate,
  hash,
  type Database,
  type Queryable,
} from './database.ts'
import { resultsCSV } from './export.ts'
import { randomInt } from 'node:crypto'
import {
  facilityFields,
  type FacilityDetails,
  seed,
  simulate,
  activeTests,
  names,
  roles,
  type Data,
  type Report,
} from '../app/model.ts'
import { render } from './pdf.ts'
import {
  auth,
  session,
  validName,
  answer,
  fail,
  fresh,
  audit,
  throttle,
  headers,
  type Account,
} from './auth.ts'
import { manage } from './admin.ts'
import { ownerAccount } from './owner.ts'
import { profile, photo } from './profile.ts'

export type Workspace = Data & {
  pending: unknown[]
  outbound: string[]
  incoming: string[]
  revoked: boolean
  pinHash?: string
  pinUntil?: number
}
const conflict = () =>
  fail('Updated on another screen. Refresh and try again.', 409)
const invalid = () =>
  fail('Check the patient code and request a fresh sharing PIN.', 422)
const pinBucket = (id: string) => 'sharing-pin:' + id
const keyFor = (id: string) => 'account/' + id
const mint = () => 'HN-' + fresh(24)
const init = (account: Account): Workspace => ({
  ...seed(Date.now()),
  name: account.display_name,
  patientId: account.patient_id ?? '',
  reports: [],
  pending: [],
  outbound: [],
  incoming: [],
  revoked: false,
  token: account.role === 0 ? mint() : '',
})
function log(d: Workspace, org: number, title: string) {
  d.logs.unshift({ at: Date.now(), org, title })
}
function visible(d: Workspace, r: Report, org: number) {
  return org
    ? r.org === org && !d.incoming.includes(r.id)
    : r.org === 0 || d.incoming.includes(r.id)
}

export async function handle(
  req: Request,
  db: Database,
  context: { ip?: string; owner?: string } = {},
) {
  try {
    const url = new URL(req.url)
    if (
      req.headers.get('sec-fetch-site') === 'cross-site' ||
      (req.headers.has('origin') && req.headers.get('origin') !== url.origin)
    )
      return fail('Open Hema Nexus directly.', 403)
    const post = req.method === 'POST'
    const updates = req.method === 'GET' && url.pathname === '/api/workspace'
    if (
      !post &&
      !updates &&
      !(
        req.method === 'GET' &&
        ['/api/report', '/api/results.csv'].includes(url.pathname)
      )
    )
      return fail('Unavailable.', 404)
    let b: any = {}
    if (post) {
      if (!req.headers.get('content-type')?.startsWith('application/json'))
        return fail('JSON required.', 415)
      const max = url.pathname === '/api/photo' ? 455000 : 8192
      if (+(req.headers.get('content-length') ?? 0) > max)
        return fail('Request too large.', 413)
      const raw = await req.text()
      if (raw.length > max) return fail('Request too large.', 413)
      try {
        b = JSON.parse(raw)
      } catch {
        return fail('Invalid request.')
      }
      if (!b || typeof b !== 'object' || Array.isArray(b))
        return fail('Invalid request.')
    }
    const owner = context.owner ?? ownerAccount
    // Only authentication and scan throttles commit on failed validation.
    // All multi-record operations roll back on conflict.
    let denied: Response | undefined
    const response = await db.transaction(async (sql) => {
      if (url.pathname === '/api/auth') {
        const res = await auth(sql, req, b, context.ip ?? 'local', owner)
        if (!res.ok) {
          denied = res
          return answer({})
        }
        return res
      }
      const account = await session(sql, req, !updates)
      if (!account || (account.role === 3 && owner !== account.account_id))
        return fail('Sign in again to continue.', 401)
      if (updates) {
        // Never extend the idle timeout. A switched browser session must not
        // send the next patient's records to the previously open dashboard.
        if (
          account.role !== 0 ||
          req.headers.get('x-hn-account') !== account.account_id
        )
          return fail('Patient session changed.', 403)
        const current = (
          await sql.query(
            'SELECT revision FROM hn_workspaces WHERE session_key=$1',
            [keyFor(account.account_id)],
          )
        ).rows[0]
        if (!current) return conflict()
        if (String(current.revision) === url.searchParams.get('revision'))
          return new Response(null, { status: 204, headers })
        return workspace(sql, account, url, { action: 'load' })
      }
      if (url.pathname === '/api/admin') return manage(sql, account, b)
      if (url.pathname === '/api/photo') return photo(sql, account, b)
      if (account.role === 3 || (post && b.org !== account.role))
        return fail('Access denied.', 403)
      if (
        b.action === 'scan' &&
        !(await throttle(sql, 'scan:' + account.account_id, 12, 300))
      ) {
        denied = fail('Too many scans. Wait five minutes.', 429)
        return answer({})
      }
      const res = await workspace(sql, account, url, b)
      if (b.action === 'scan' && res.status === 422) {
        denied = res
        return answer({})
      }
      return res
    })
    return denied ?? response
  } catch (problem) {
    if (problem instanceof ConcurrentUpdate) return conflict()
    const code = String((problem as { code?: string })?.code)
    console.error(
      'Workspace operation failed',
      /^[0-9A-Z]{5}$/.test(code) ? code : 'unavailable',
    )
    return fail('The service is temporarily unavailable. Please retry.', 503)
  }
}

async function workspace(sql: Queryable, account: Account, url: URL, b: any) {
  const db = new Records(sql),
    uid = account.account_id,
    org = account.role,
    key = keyFor(uid),
    now = Date.now()
  const row = await db.read(key)
  if (url.pathname !== '/api/workspace') {
    if (!row || url.searchParams.get('workspace') !== String(org))
      return fail('Report unavailable.', 404)
    const reports = row.reports.filter((r) => visible(row, r, org))
    if (url.pathname === '/api/results.csv') {
      await audit(sql, uid, 'Exported results')
      return resultsCSV(reports)
    }
    const r = reports.find((x) => x.id === url.searchParams.get('id'))
    if (!r) return fail('Report unavailable.', 404)
    const patient = r.patientId
      ? (
          await sql.query(
            'SELECT account_id FROM hn_accounts WHERE patient_id=$1',
            [r.patientId],
          )
        ).rows[0]
      : undefined
    const person = patient ? await profile(sql, patient.account_id) : undefined
    const bytes = await render(r, url.searchParams.get('tz') || 'UTC', person)
    const disposition =
      url.searchParams.get('view') === '1' ? 'inline' : 'attachment'
    await audit(sql, uid, 'Opened PDF', r.id)
    return new Response(new Uint8Array(bytes), {
      headers: {
        ...headers,
        'Content-Type': 'application/pdf',
        'Content-Disposition':
          disposition + '; filename="Hema-Nexus-' + r.id + '.pdf"',
      },
    })
  }
  const a = b.action,
    d = row ?? init(account),
    revision = row?.revision
  if (!row && a !== 'load') return conflict()
  if (!['load', 'show-qr'].includes(a) && b.revision !== d.revision)
    return conflict()
  let changed = !row,
    match = '',
    matchId = '',
    matchDetails: Demographics | undefined,
    shared: Report[] = [],
    pin = ''
  const alias = typeof b.name === 'string' ? b.name.trim() : ''
  const tests: number[] = b.tests
  const valid =
    Array.isArray(tests) &&
    tests.length &&
    new Set(tests).size === tests.length &&
    tests.every((i) => Number.isInteger(i) && activeTests.includes(i))
  async function details(id: string): Promise<Demographics> {
    const record = (
      await sql.query(
        'SELECT dob::text AS dob, sex FROM hn_accounts WHERE account_id=$1 AND role=0',
        [id],
      )
    ).rows[0]
    return { age: ageAt(record?.dob, now), sex: record?.sex }
  }
  function report(
    indices: number[],
    who: string,
    values: Record<number, string>,
    rid: string,
    patientId?: string,
    info: Demographics = {},
    opened?: number,
  ) {
    const result: Report = {
      id: rid,
      age: info.age,
      sex: info.sex,
      opened,
      who,
      org,
      values,
      at: now,
      demo: true,
      patientId,
      facility: org ? account.display_name : 'Self-test',
      name: indices.length === 1 ? names[indices[0]] + ' test' : 'Health panel',
    }
    d.reports.unshift(result)
    return result
  }
  if (a === 'load' || (a === 'show-qr' && !org)) {
    // A patient card has no time limit. Loading it never rotates the identifier.
  } else {
    changed = true
    if (a === 'read') d.read = now
    else if (!org) {
      if (a === 'rotate' || a === 'revoke' || a === 'pin') {
        d.pinHash = undefined
        d.pinUntil = 0
        await sql.query('DELETE FROM hn_limits WHERE bucket=$1', [
          hash(pinBucket(uid)),
        ])
        await sql.query('DELETE FROM hn_grants WHERE patient=$1', [uid])
        if (a === 'pin' && d.token) {
          pin = String(randomInt(10000)).padStart(4, '0')
          d.pinHash = hash(d.token + pin)
          d.pinUntil = now + 300000
          log(d, 0, 'QR sharing PIN issued')
        } else if (a === 'pin') return invalid()
        else {
          d.revoked = a === 'revoke'
          d.token = d.revoked ? '' : mint()
          log(d, 0, d.revoked ? 'QR code revoked' : 'QR code replaced')
        }
      } else if (a === 'profile' && validName(alias)) {
        const dob = b.dob || null,
          sex = b.sex || null
        if (
          dob &&
          (typeof dob !== 'string' ||
            !/^\d{4}-\d{2}-\d{2}$/.test(dob) ||
            isNaN(Date.parse(dob)) ||
            new Date(dob).toISOString().slice(0, 10) !== dob ||
            dob < '1900-01-01' ||
            Date.parse(dob) > now)
        )
          return fail('Check the date of birth.')
        if (sex && !['Female', 'Male', 'Other', 'Undisclosed'].includes(sex))
          return fail('Check the selected sex.')
        await sql.query(
          'UPDATE hn_accounts SET display_name=$1,dob=$2,sex=$3 WHERE account_id=$4',
          [alias, dob, sex, uid],
        )
        d.name = alias
        log(d, 0, 'Profile updated')
      } else if (a === 'test' && valid) {
        report(
          tests,
          d.name,
          simulate(tests, b.mixed === true),
          'HN-' + fresh(8),
          d.patientId,
          await details(uid),
        )
        log(d, 0, 'Simulated report available')
      } else return fail('Check the profile or selected tests.')
    } else if (a === 'facility-profile') {
      if (
        !b.details ||
        typeof b.details !== 'object' ||
        Array.isArray(b.details)
      )
        return fail('Check the facility details.')
      const details: FacilityDetails = {}
      for (const k of Object.keys(
        facilityFields,
      ) as (keyof FacilityDetails)[]) {
        const value = b.details[k] ?? ''
        if (
          typeof value !== 'string' ||
          value.length > (k === 'address' ? 180 : 90) ||
          /[\x00-\x1f\x7f]/.test(value)
        )
          return fail('Check the facility details.')
        if (value.trim()) details[k] = value.trim()
      }
      if (details.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email))
        return fail('Check the email address.')
      d.facilityDetails = details
      log(d, org, 'Facility profile updated')
      await audit(sql, uid, 'Facility profile updated')
    } else if (a === 'scan' || a === 'visit') {
      if (typeof b.token !== 'string') return invalid()
      const label = isPatientCode(b.token)
      if (!label && !/^HN-[a-f0-9]{48}$/.test(b.token)) return invalid()
      // Printed IDs are public identifiers. Keep the PIN and visit grant bound to the private, revocable card.
      const target = label
        ? (
            await sql.query(
              "SELECT 'account/'||account_id AS target FROM hn_accounts WHERE patient_id=$1 AND role=0 AND status='active'",
              [b.token],
            )
          ).rows[0]?.target
        : await db.lookup(b.token)
      if (!target?.startsWith('account/')) return invalid()
      const pid = target.slice(8),
        patient = await db.read(target)
      if (
        !patient ||
        !patient.token ||
        patient.revoked ||
        (label ? patient.patientId !== b.token : patient.token !== b.token) ||
        !(
          await sql.query(
            "SELECT 1 FROM hn_accounts WHERE account_id=$1 AND role=0 AND status='active'",
            [pid],
          )
        ).rows.length
      )
        return invalid()
      if (a === 'scan') {
        if (
          typeof b.pin !== 'string' ||
          !/^\d{4}$/.test(b.pin) ||
          !patient.pinUntil ||
          patient.pinUntil <= now ||
          // One attempt budget per PIN across facilities and both card formats.
          !(await throttle(sql, pinBucket(pid), 3, 300)) ||
          patient.pinHash !== hash(patient.token + b.pin)
        )
          return invalid()
        patient.pinUntil = 0
        patient.pinHash = undefined
        await sql.query(
          `INSERT INTO hn_grants(staff_id,patient,qr_digest,expires_at) VALUES($1,$2,$3,now()+interval '10 minutes')
       ON CONFLICT(staff_id,patient) DO UPDATE SET expires_at=excluded.expires_at,qr_digest=excluded.qr_digest`,
          [uid, pid, hash(patient.token)],
        )
        match = patient.name
        matchId = patient.patientId!
        matchDetails = await details(pid)
        shared = patient.reports.filter((r) => visible(patient, r, 0))
        log(
          patient,
          0,
          (label ? 'Barcode' : 'QR') +
            ' history shared with ' +
            account.display_name,
        )
        log(d, org, label ? 'Barcode history checked' : 'QR history checked')
      } else {
        if (b.consent !== true) return fail('Confirm patient consent.')
        if (
          !(
            await sql.query(
              'DELETE FROM hn_grants WHERE staff_id=$1 AND patient=$2 AND qr_digest=$3 AND expires_at>now() RETURNING patient',
              [uid, pid, hash(patient.token)],
            )
          ).rows.length
        )
          return invalid()
        if (
          d.visits.some(
            (v) =>
              v.patientId === patient.patientId &&
              !['Rejected', 'Published'].includes(v.status),
          )
        )
          return fail('This patient already has an open visit.')
        const visitId = 'V-' + fresh(9)
        d.visits.unshift({
          id: visitId,
          ...(await details(pid)),
          patientId: patient.patientId,
          who: patient.name,
          org,
          at: now,
          tests: [],
          status: 'Waiting',
        })
        d.outbound.push(visitId)
        log(
          patient,
          0,
          (label ? 'Barcode' : 'QR') +
            ' visit opened by ' +
            account.display_name,
        )
        log(d, org, label ? 'Barcode visit opened' : 'QR visit opened')
      }
      patient.revision++
      if (!(await db.save(target, patient, patient.revision - 1)))
        return conflict()
      await audit(
        sql,
        uid,
        (label ? 'Barcode' : 'QR') +
          (a === 'scan' ? ' history shared' : ' visit opened'),
        pid,
      )
    } else if (a === 'register' && validName(alias)) {
      d.visits.unshift({
        id: 'W-' + fresh(9),
        who: alias,
        org,
        at: now,
        tests: [],
        status: 'Waiting',
      })
      log(d, org, 'Walk-in registered')
    } else {
      const v = d.visits.find((v) => v.id === b.id && v.org === org)
      if (!v) return fail('Visit unavailable.', 403)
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
        const result = report(
          v.tests,
          v.who,
          v.values,
          v.id,
          v.patientId,
          v,
          v.at,
        )
        v.status = 'Published'
        if (v.patientId) {
          const patient = (
            await sql.query(
              'SELECT account_id FROM hn_accounts WHERE patient_id=$1',
              [v.patientId],
            )
          ).rows[0]
          if (!patient) return fail('Patient unavailable.', 409)
          const target = keyFor(patient.account_id),
            pd = await db.read(target)
          if (!pd) return conflict()
          pd.reports.unshift(result)
          pd.incoming.push(result.id)
          pd.revision++
          log(pd, 0, 'New report from ' + account.display_name)
          if (!(await db.save(target, pd, pd.revision - 1))) return conflict()
        }
      } else return fail('Action unavailable for this visit.')
      log(d, org, roles[org] + ' · ' + v.id + ' · ' + v.status)
      await audit(sql, uid, v.status, v.id)
    }
  }
  if (changed) {
    d.revision++
    if (!(await db.save(key, d, revision))) return conflict()
  }
  const person =
    !org && ['load', 'profile'].includes(a)
      ? await profile(sql, uid)
      : undefined
  return answer({
    name: d.name,
    facilityDetails: org ? d.facilityDetails : undefined,
    patientId: d.patientId,
    anchor: d.anchor,
    token: org ? '' : d.token,
    expires: 0,
    read: d.read,
    revision: d.revision,
    serverTime: now,
    match,
    matchId,
    matchDetails,
    shared,
    pin,
    pinUntil: d.pinUntil,
    person,
    visits: d.visits.filter((v) => v.org === org),
    reports: d.reports.filter((r) => visible(d, r, org)),
    logs: d.logs.filter((l) => l.org === org),
  })
}
