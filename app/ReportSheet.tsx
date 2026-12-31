import { Stripes } from './Labels'
import {
  methods,
  specimen,
  reference,
  sections,
  noteFor,
  type Demographics,
} from './reference'
import type { Person, Report } from './model'
import { roles } from './model'
export function Flag({ flag }: { flag: string }) {
  return (
    <span className="labFlag" data-flag={flag}>
      {flag}
    </span>
  )
}
export function Reading({
  i,
  value,
  context,
}: {
  i: number
  value: string
  context: Demographics
}) {
  const r = reference(i, value, context)
  return (
    <span className="reading">
      <Flag flag={r.flag} />
      <span>
        Ref. {r.limit} {r.unit}
      </span>
    </span>
  )
}
const stamp = (at: number) =>
  new Date(at).toLocaleString('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
export function Results({
  values,
  context,
}: {
  values: Report['values']
  context: Demographics
}) {
  return (
    <div className="labResults">
      {sections(values).map((g) => (
        <section className="labSection" key={g.title}>
          <h4>{g.title}</h4>
          <table>
            <thead>
              <tr>
                <th>Test</th>
                <th>Result</th>
                <th>Reference interval</th>
                <th>Flag</th>
                <th>Proposed method</th>
              </tr>
            </thead>
            <tbody>
              {g.ids.map((i) => {
                const r = reference(i, values[i], context)
                return (
                  <tr key={i}>
                    <td>{r.name}</td>
                    <td>
                      <strong>{values[i]}</strong> {r.unit}
                    </td>
                    <td>{r.limit}</td>
                    <td>
                      <Flag flag={r.flag} />
                    </td>
                    <td>{methods[i] || '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
      ))}
      <small className="labNote">
        {noteFor(context)} Unrated results have no applicable comparison.{' '}
        <a href="/manual.html#limits" target="_blank" rel="noreferrer">
          Reference guide ↗
        </a>
      </small>
    </div>
  )
}
export function ReportSheet({ r, person }: { r: Report; person?: Person }) {
  return (
    <article className="labSheet">
      <div className="labHeading">
        <img src="/favicon.svg" alt="" />
        <div>
          <strong>Hema Nexus</strong>
          <span>Laboratory report</span>
        </div>
        {person?.photo ? (
          <img className="labPhoto" src={person.photo} alt="Patient" />
        ) : (
          <span />
        )}
      </div>
      <div className="labCaption">Simulated report · {r.name}</div>
      <dl className="labGrid">
        {[
          ['Patient', r.who],
          ['Report ID', r.id],
          [
            'Age / Sex',
            (r.age == null ? '—' : r.age + ' Y') + ' / ' + (r.sex || '—'),
          ],
          ['Reported', stamp(r.at)],
          ['Centre', r.facility || roles[r.org]],
          ['Visit opened', r.opened ? stamp(r.opened) : '—'],
          ['Patient ID', r.patientId || 'Walk-in'],
          ['Source', roles[r.org]],
          ['Date of birth', person?.dob || '—'],
          [
            'Time zone',
            Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
          ],
        ].map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {r.patientId && <Stripes id={r.patientId} />}
      <div className="labSample">
        <b>Proposed collection</b> · {specimen(r.values)}
      </div>
      <Results values={r.values} context={r} />
      <div className="labEnd">
        No specimen collected. Methods are proposed for Hema Nexus. All values
        are simulated. Do not use for medical decisions.
      </div>
    </article>
  )
}
