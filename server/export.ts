import { reference, methods } from '../app/reference.ts'
import { names, units, roles, type Report } from '../app/model.ts'

function field(text: string) {
  // Treat user-entered spreadsheet formulas as literal text.
  const safe = /^[\s\u0000-\u001f]*[=+@\-]/u.test(text) ? "'" + text : text
  return '"' + safe.replaceAll('"', '""') + '"'
}
export function resultsCSV(reports: Report[]) {
  const rows = [
    [
      'Report ID',
      'Time (UTC)',
      'Workspace',
      'Patient',
      'Panel',
      'Measurement',
      'Result',
      'Unit',
      'Data type',
      'Example interval',
      'Flag',
      'Proposed method',
    ],
  ]
  for (const r of reports) {
    for (const [i, value] of Object.entries(r.values)) {
      rows.push([
        r.id,
        new Date(r.at).toISOString(),
        roles[r.org],
        r.who,
        r.name,
        names[+i],
        value,
        units[+i],
        /^HN-\d{4}$/.test(r.id) ? 'Sample' : 'Simulated',
        reference(+i, value, r).limit,
        reference(+i, value, r).flag,
        methods[+i] || '',
      ])
    }
  }
  return new Response(
    '\uFEFF' +
      rows.map((row) => row.map(field).join(',')).join('\r\n') +
      '\r\n',
    {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition':
          'attachment; filename="Hema-Nexus-demo-results.csv"',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    },
  )
}
