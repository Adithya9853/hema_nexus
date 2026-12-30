import { type Queryable } from './database.ts'
import { answer, audit, fail, headers, type Account } from './auth.ts'

import { facilityRecord } from './facility.ts'
import { profile } from './profile.ts'
import { render } from './pdf.ts'
import type { Report } from '../app/model.ts'

async function patientRecord(sql: Queryable, owner: Account, b: any) {
  const { patientId, reportId } = b
  if (typeof patientId !== 'string' || !/^HN-[A-F0-9]{16}$/.test(patientId))
    return fail('Patient unavailable.', 404)
  const pdf = b.action === 'patient-pdf'
  if (
    pdf &&
    reportId !== 'all' &&
    (typeof reportId !== 'string' ||
      !/^(HN-[a-f0-9]{16}|V-[a-f0-9]{18})$/.test(reportId))
  )
    return fail('Select a report or all reports.')
  const account = (
    await sql.query(
      'SELECT account_id,login,status,created_at FROM hn_accounts WHERE patient_id=$1 AND role=0',
      [patientId],
    )
  ).rows[0]
  if (!account) return fail('Patient unavailable.', 404)
  const person = await profile(sql, account.account_id)
  if (!person || person.patientId !== patientId)
    return fail('Patient unavailable.', 404)
  // A linked report already has a patient copy. Never join by name or return the facility duplicate.
  const reports: Report[] = (
    await sql.query(
      `SELECT r.data FROM hn_reports r JOIN hn_workspaces w ON w.id=r.workspace_id
   WHERE w.session_key=$1 AND r.data->>'patientId'=$2 AND r.source IN ('received','self_test')
   AND ($3::text IS NULL OR r.report_id=$3)
   ORDER BY r.recorded_at DESC,r.report_id`,
      [
        'account/' + account.account_id,
        patientId,
        pdf && reportId !== 'all' ? reportId : null,
      ],
    )
  ).rows.map((r) => r.data)
  if (pdf) {
    if (!reports.length)
      return fail('No published report found for this patient.', 404)
    const bytes = await render(
      reports,
      typeof b.tz === 'string' ? b.tz : 'UTC',
      person,
    )
    await audit(
      sql,
      owner.account_id,
      reportId === 'all'
        ? 'Downloaded all reports (' + reports.length + ')'
        : 'Downloaded report ' + reportId,
      account.account_id,
    )
    return new Response(new Uint8Array(bytes), {
      headers: {
        ...headers,
        'Content-Type': 'application/pdf',
        'Content-Disposition':
          'attachment; filename="Hema-Nexus-' +
          patientId +
          '-' +
          reportId +
          '.pdf"',
      },
    })
  }
  // Select only visit metadata. Unpublished readings stay inside the facility workflow.
  const visits = (
    await sql.query(
      `SELECT v.visit_id AS id, v.opened_at AS opened, v.facility AS org,
          w.state->>'name' AS facility, v.status, v.data->'tests' AS tests
   FROM hn_visits v JOIN hn_workspaces w ON w.id=v.workspace_id
   WHERE v.data->>'patientId'=$1 AND v.visit_id LIKE 'V-%'
   ORDER BY v.opened_at DESC, v.visit_id`,
      [patientId],
    )
  ).rows
  await audit(
    sql,
    owner.account_id,
    'Viewed patient record',
    account.account_id,
  )
  return answer({
    person,
    login: account.login,
    registered: account.created_at,
    status: account.status,
    visits,
    reports,
  })
}

export async function manage(sql: Queryable, a: Account, b: any) {
  if (a.role !== 3) return fail('Owner access required.', 403)
  if (b.action === 'facility' || b.action === 'facility-pdf')
    return facilityRecord(sql, a, b)
  if (b.action === 'patient' || b.action === 'patient-pdf')
    return patientRecord(sql, a, b)
  if (b.action === 'manage') {
    if (
      typeof b.target !== 'string' ||
      !['approve', 'block', 'restore', 'signout'].includes(b.command)
    )
      return fail('Invalid change.')
    const row = (
      await sql.query(
        'SELECT role,status FROM hn_accounts WHERE account_id=$1 FOR UPDATE',
        [b.target],
      )
    ).rows[0]
    if (!row || row.role === 3) return fail('Account unavailable.', 403)
    if (
      (b.command === 'approve' && row.status !== 'pending') ||
      (b.command === 'restore' && row.status !== 'blocked') ||
      (b.command === 'block' && row.status === 'blocked')
    )
      return fail('Refresh the list.', 409)
    if (b.command !== 'signout') {
      await sql.query('UPDATE hn_accounts SET status=$2 WHERE account_id=$1', [
        b.target,
        b.command === 'block' ? 'blocked' : 'active',
      ])
    }
    await sql.query('DELETE FROM hn_sessions WHERE account_id=$1', [b.target])
    await sql.query('DELETE FROM hn_grants WHERE patient=$1 OR staff_id=$1', [
      b.target,
    ])
    await audit(sql, a.account_id, 'Admin · ' + b.command, b.target)
    return answer({ done: true })
  }
  if (b.action !== 'list') return fail('Unknown request.')
  const page =
    Number.isSafeInteger(b.page) && b.page >= 0 && b.page < 100000 ? b.page : 0
  const search =
    typeof b.search === 'string'
      ? b.search.trim().toLowerCase().slice(0, 64)
      : ''
  const views: Record<string, string> = {
    accounts: `SELECT a.account_id AS id,a.login,a.display_name AS name,a.role,a.status,a.patient_id,a.created_at AS registered,
 (SELECT count(*)::int FROM hn_sessions s WHERE s.account_id=a.account_id AND expires_at>now() AND seen_at>now()-interval '30 minutes') AS sessions
 FROM hn_accounts a WHERE a.role<>3`,
    visits: `SELECT v.visit_id, v.patient_id, v.patient_name, coalesce(a.display_name,CASE v.facility WHEN 1 THEN 'Hospital' ELSE 'Centre' END) AS facility,a.account_id AS facility_id, v.status,v.opened_at FROM hn_visit_directory v
    JOIN hn_workspaces w ON w.id=v.workspace_id LEFT JOIN hn_accounts a ON w.session_key='account/'||a.account_id AND a.role=v.facility`,
    reports: `SELECT r.report_id,r.patient_name,r.panel,r.source,r.recorded_at,coalesce(r.data->>'patientId',v.patient_id) AS patient_id,a.display_name AS facility,a.account_id AS facility_id
 FROM hn_reports r JOIN hn_workspaces w ON w.id=r.workspace_id LEFT JOIN hn_accounts a ON w.session_key='account/'||a.account_id AND a.role=r.facility AND a.role IN (1,2) LEFT JOIN hn_visit_directory v ON r.workspace_id=v.workspace_id AND v.visit_id=r.report_id WHERE r.source IN ('self_test','facility')`,
    results: `SELECT m.report_id,m.patient_name,m.measurement,m.result,m.unit,m.recorded_at,coalesce(r.data->>'patientId',v.patient_id) AS patient_id,a.display_name AS facility,a.account_id AS facility_id FROM hn_collected_results m JOIN hn_reports r USING(workspace_id,report_id) JOIN hn_workspaces w ON w.id=r.workspace_id LEFT JOIN hn_accounts a ON w.session_key='account/'||a.account_id AND a.role=r.facility AND a.role IN (1,2) LEFT JOIN hn_visit_directory v ON r.workspace_id=v.workspace_id AND v.visit_id=r.report_id`,
    activity: `SELECT a.id,coalesce(u.login,'System') AS actor,a.event,coalesce(t.login,a.subject) AS subject,a.at FROM hn_audit a LEFT JOIN hn_accounts u ON u.account_id=a.actor LEFT JOIN hn_accounts t ON t.account_id=a.subject`,
  }
  const order: Record<string, string> = {
    accounts: "(status='pending') DESC,registered DESC,id",
    visits: 'opened_at DESC,visit_id',
    reports: 'recorded_at DESC,report_id',
    results: 'recorded_at DESC,report_id,measurement',
    activity: 'id DESC',
  }
  const view = b.view
  if (typeof view !== 'string' || !Object.hasOwn(views, view))
    return fail('Invalid view.')
  const rows = (
    await sql.query(
      `SELECT * FROM (${views[view]}) t WHERE strpos(lower(row_to_json(t)::text),$1)>0 ORDER BY ${order[view]} LIMIT 26 OFFSET $2`,
      [search, page * 25],
    )
  ).rows
  const stats = (
    await sql.query(
      `SELECT count(*) FILTER(WHERE role=0)::int AS patients,count(*) FILTER(WHERE role IN (1,2) AND status='active')::int AS facilities,count(*) FILTER(WHERE status='pending' AND role<>3)::int AS pending,(SELECT count(*)::int FROM hn_reports WHERE source IN ('self_test','facility')) AS reports FROM hn_accounts`,
    )
  ).rows[0]
  if (view === 'results' || view === 'reports')
    await audit(sql, a.account_id, 'Viewed ' + view)
  return answer({ rows: rows.slice(0, 25), more: rows.length > 25, stats })
}
