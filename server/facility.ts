import type { Queryable } from './database.ts'
import { answer, audit, fail, headers, type Account } from './auth.ts'
import { render } from './pdf.ts'
import { portraitProfile } from './profile.ts'
import type { Report, Person } from '../app/model.ts'

// Resolve one facility account and its immutable workspace key, including before first login.
export async function facilityRecord(sql: Queryable, owner: Account, b: any) {
  if (owner.role !== 3) return fail('Owner access required.', 403)
  const { facilityId, reportId } = b
  const pdf = b.action === 'facility-pdf'
  if (typeof facilityId !== 'string' || !/^[a-f0-9]{32}$/.test(facilityId))
    return fail('Facility unavailable.', 404)
  if (
    pdf &&
    reportId !== 'all' &&
    (typeof reportId !== 'string' || !/^(V|W)-[a-f0-9]{18}$/.test(reportId))
  )
    return fail('Select a report or all reports.')
  const f = (
    await sql.query(
      `SELECT a.display_name AS name,a.role,a.login,a.status,a.created_at AS registered,
 w.id AS workspace, w.state->'facilityDetails' AS details,
 (SELECT count(*)::int FROM hn_sessions s WHERE s.account_id=a.account_id AND s.expires_at>now() AND s.seen_at>now()-interval '30 minutes') AS sessions,
 (SELECT max(at) FROM hn_audit WHERE actor=a.account_id AND event='Signed in') AS last_login
 FROM hn_accounts a LEFT JOIN hn_workspaces w ON w.session_key='account/'||a.account_id
 WHERE a.account_id=$1 AND a.role IN (1,2)`,
      [facilityId],
    )
  ).rows[0]
  if (!f) return fail('Facility unavailable.', 404)
  const reports: Report[] = (
    await sql.query(
      `SELECT data FROM hn_reports
 WHERE workspace_id=$1 AND facility=$2 AND source='facility'
 AND ($3::text IS NULL OR report_id=$3)
 ORDER BY recorded_at DESC,report_id`,
      [f.workspace, f.role, pdf && reportId !== 'all' ? reportId : null],
    )
  ).rows.map((r) => r.data)
  if (pdf) {
    if (!reports.length) return fail('No matching published reports.', 404)
    const ids = [...new Set(reports.map((r) => r.patientId).filter(Boolean))]
    const people = new Map<string, Person>()
    if (ids.length) {
      const rows = (
        await sql.query(
          `SELECT patient_id,display_name,dob::text AS dob,sex,portrait FROM hn_accounts
    WHERE role=0 AND patient_id=ANY($1::text[])`,
          [ids],
        )
      ).rows
      for (const row of rows) people.set(row.patient_id, portraitProfile(row))
    }
    const bytes = await render(
      reports,
      typeof b.tz === 'string' ? b.tz : 'UTC',
      people,
    )
    if (bytes.length > 4400000)
      return fail(
        'This file is too large. Download individual reports instead.',
        413,
      )
    await audit(
      sql,
      owner.account_id,
      reportId === 'all'
        ? 'Downloaded facility reports (' + reports.length + ')'
        : 'Downloaded facility report ' + reportId,
      facilityId,
    )
    return new Response(new Uint8Array(bytes), {
      headers: {
        ...headers,
        'Content-Type': 'application/pdf',
        'Content-Disposition':
          'attachment; filename="Hema-Nexus-' +
          f.login +
          '-' +
          reportId +
          '.pdf"',
      },
    })
  }
  const visits = (
    await sql.query(
      `SELECT visit_id AS id,patient_name AS name,data->>'patientId' AS patient_id,
  opened_at AS opened,status,data->'tests' AS tests FROM hn_visits
  WHERE workspace_id=$1 AND facility=$2 ORDER BY opened_at DESC,visit_id`,
      [f.workspace, f.role],
    )
  ).rows
  await audit(sql, owner.account_id, 'Viewed facility record', facilityId)
  const { workspace, ...facility } = f
  return answer({ facility, visits, reports })
}
