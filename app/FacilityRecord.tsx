import { Reading } from './ReportSheet'
import { useState } from 'react'
import {
  Hospital,
  Microscope,
  RefreshCw,
  X,
  ChevronRight,
  ChevronDown,
  UserRound,
  FileText,
  Search,
} from 'lucide-react'
import { date, useAdminRecord } from './useAdminRecord'
import {
  facilityFields,
  roles,
  names,
  units,
  type Report,
  type Visit,
  type FacilityDetails,
} from './model'
import './facilityRecord.css'

type Entry = Pick<Visit, 'id' | 'tests' | 'status'> & {
  name: string
  patient_id: string | null
  opened: string
}
type FacilityData = {
  facility: {
    name: string
    role: number
    login: string
    status: string
    registered: string
    sessions: number
    last_login: string | null
    details: FacilityDetails | null
  }
  visits: Entry[]
  reports: Report[]
}
const keyOf = (v: Entry) => v.patient_id || v.id
export default function FacilityRecord({
  facilityId,
  openPatient,
  close,
}: {
  facilityId: string
  openPatient: (id: string) => void
  close: () => void
}) {
  const { dialog, info, error, reload, downloading, downloadError, pdf } =
    useAdminRecord<FacilityData>('facility', facilityId)
  const [tab, change] = useState('Patients')
  const [search, setSearch] = useState('')
  const [test, filter] = useState('')
  const [person, select] = useState('')
  const [tested, onlyTested] = useState(false)
  const f = info?.facility
  const visits = info?.visits ?? []
  const reports = info?.reports ?? []
  const byId = new Map(reports.map((r) => [r.id, r]))
  const patients = new Map<string, Entry[]>()
  for (const v of visits) {
    const key = keyOf(v)
    if (!patients.has(key)) patients.set(key, [])
    patients.get(key)!.push(v)
  }
  const selected = patients.get(person)?.[0]
  const query = search.trim().toLowerCase()
  const matches = (...items: (string | null | undefined)[]) =>
    items.join(' ').toLowerCase().includes(query)
  const visibleVisits = visits.filter(
    (v) =>
      (!person || person === keyOf(v)) &&
      matches(
        v.name,
        v.patient_id,
        v.id,
        v.status,
        ...v.tests.map((i) => names[i]),
      ),
  )
  const visibleReports = reports.filter(
    (r) =>
      (!person || person === (r.patientId || r.id)) &&
      matches(
        r.who,
        r.patientId,
        r.name,
        r.id,
        ...Object.keys(r.values).map((i) => names[+i]),
      ) &&
      (tab !== 'Results' || test === '' || r.values[+test] != null),
  )
  const visiblePeople = Array.from(patients.entries()).filter(
    ([, group]) =>
      group.some((v) =>
        matches(v.name, v.patient_id, v.id, ...v.tests.map((i) => names[i])),
      ) &&
      (!tested ||
        group.some((v) => v.status === 'Published' || v.status === 'Review')),
  )
  const tabs = [
    ['Patients', patients.size],
    ['Visits', visits.length],
    [
      'Results',
      reports.reduce((sum, r) => sum + Object.keys(r.values).length, 0),
    ],
    ['Reports', reports.length],
  ] as const
  function choose(key: string) {
    if (key === 'Patients') select('')
    change(key)
    setSearch('')
    filter('')
  }
  function name(label: string, id?: string | null) {
    return id ? (
      <button
        className="linkedPerson"
        aria-label={'Open patient record for ' + label + ' ' + id}
        onClick={() => openPatient(id)}
      >
        {label}
        <ChevronRight />
      </button>
    ) : (
      <strong>{label}</strong>
    )
  }
  function values(r: Report) {
    return Object.entries(r.values)
      .filter(([i]) => tab !== 'Results' || !test || test === i)
      .map(([i, v]) => (
        <div key={i} className="recordLine">
          <span>{names[+i]}</span>
          <b>
            {v} {units[+i]}
            <Reading i={+i} value={v} context={r} />
          </b>
        </div>
      ))
  }
  return (
    <dialog
      ref={dialog}
      className="patientRecord facilityRecord"
      aria-labelledby="facilityTitle"
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <div className="recordBar row">
        <h2 id="facilityTitle">Facility record</h2>
        <button
          className="round push"
          aria-label="Refresh facility record"
          disabled={!!downloading || (!info && !error)}
          onClick={() => reload((n) => n + 1)}
        >
          <RefreshCw />
        </button>
        <button
          className="round"
          aria-label="Close facility record"
          onClick={close}
        >
          <X />
        </button>
      </div>
      {error ? (
        <div role="alert" className="recordBody">
          {error}{' '}
          <button className="link" onClick={() => reload((n) => n + 1)}>
            Retry
          </button>
        </div>
      ) : !f ? (
        <p className="empty" role="status">
          Loading facility…
        </p>
      ) : (
        <div className="recordBody">
          <section className="recordHero">
            <div className="row">
              <div className="recordPortrait">
                {f.role === 1 ? (
                  <Hospital size={32} />
                ) : (
                  <Microscope size={32} />
                )}
              </div>
              <div className="grow">
                <small>{roles[f.role]}</small>
                <h3>{f.name}</h3>
                <small>@{f.login}</small>
              </div>
              <div className="recordExport">
                {pdf('all')}
                <small>
                  {reports.length
                    ? 'Entire facility · One PDF'
                    : 'No published reports'}
                </small>
              </div>
            </div>
            <dl>
              {[
                ['Registered', date(f.registered, false)],
                ['Last sign-in', f.last_login ? date(f.last_login) : 'Never'],
                ['Active sessions', f.sessions],
                ['Account', f.status],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <details className="orgDetails">
              <summary>
                Contact &amp; registration details <ChevronDown size={16} />
              </summary>
              <dl>
                {Object.entries(facilityFields).map(([key, label]) => (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd>
                      {f.details?.[key as keyof FacilityDetails] ||
                        'Not supplied'}
                    </dd>
                  </div>
                ))}
              </dl>
              <small>
                Provided by the facility. Verify these details independently.
              </small>
            </details>
          </section>
          <div className="recordTabs" aria-label="Facility history">
            {tabs.map(([key, n]) => (
              <button
                key={key}
                aria-pressed={key === tab}
                onClick={() => choose(key)}
              >
                {key}
                <span>{n}</span>
              </button>
            ))}
          </div>
          {downloadError && (
            <p role="alert" className="warning">
              {downloadError}
            </p>
          )}
          {selected && (
            <div className="recordLine chosenPerson">
              <div className="grow">
                {name(selected.name, selected.patient_id)}
                <small>
                  {selected.patient_id || 'Walk-in · ' + selected.id}
                </small>
              </div>
              <button
                className="link"
                onClick={() => {
                  select('')
                  choose(tab)
                }}
              >
                All patients <X />
              </button>
            </div>
          )}
          <div className="orgTools">
            <label className="search">
              <Search />
              <input
                type="search"
                aria-label="Search facility records"
                placeholder="Name, test or ID"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            {tab === 'Results' && (
              <select
                value={test}
                onChange={(e) => filter(e.target.value)}
                aria-label="Filter facility measurements"
              >
                <option value="">All measurements</option>
                {names.map(
                  (n, i) =>
                    reports.some((r) => r.values[i] != null) && (
                      <option value={i} key={i}>
                        {n}
                      </option>
                    ),
                )}
              </select>
            )}
            {tab === 'Patients' && (
              <label className="row">
                <input
                  type="checkbox"
                  checked={tested}
                  onChange={(e) => onlyTested(e.target.checked)}
                />
                Tested only
              </label>
            )}
          </div>
          <section
            className="recordList appear"
            key={tab}
            aria-label={'Facility ' + tab}
          >
            {tab === 'Patients' ? (
              <>
                {!visiblePeople.length && (
                  <p className="empty">
                    {visits.length
                      ? 'No matching patients.'
                      : 'Patients will appear after their first visit.'}
                  </p>
                )}
                {visiblePeople.map(([key, group]) => {
                  const v = group[0],
                    total = group.filter((x) => byId.has(x.id)).length
                  return (
                    <article className="recordCard" key={key}>
                      <div className="row">
                        <div className="recordIcon">
                          <UserRound />
                        </div>
                        <div className="grow">
                          {name(v.name, v.patient_id)}
                          <small>{v.patient_id || 'Walk-in · ' + v.id}</small>
                        </div>
                        <button
                          className="soft"
                          onClick={() => {
                            select(key)
                            choose('Visits')
                          }}
                        >
                          View visits <ChevronRight />
                        </button>
                      </div>
                      <div className="recordLine">
                        <small>Latest · {date(v.opened)}</small>
                        <small>
                          {group.length}{' '}
                          {group.length === 1 ? 'visit' : 'visits'} · {total}{' '}
                          {total === 1 ? 'report' : 'reports'}
                        </small>
                      </div>
                    </article>
                  )
                })}
              </>
            ) : tab === 'Visits' ? (
              <>
                {!visibleVisits.length && (
                  <p className="empty">No matching visits.</p>
                )}
                {visibleVisits.map((v) => (
                  <article key={v.id} className="recordCard">
                    <div className="between">
                      <div className="grow">
                        {name(v.name, v.patient_id)}
                        <small>
                          {date(v.opened)} · {v.patient_id || 'Walk-in'}
                        </small>
                      </div>
                      <span className="recordState">{v.status}</span>
                    </div>
                    <div className="recordLine">
                      <div className="grow">
                        {v.tests.map((i) => names[i]).join(', ') ||
                          'No tests ordered'}
                        <small>{v.id}</small>
                      </div>
                      {byId.has(v.id) && pdf(v.id)}
                    </div>
                  </article>
                ))}
              </>
            ) : (
              <>
                {!visibleReports.length && (
                  <p className="empty">
                    No matching published {tab.toLowerCase()}.
                  </p>
                )}
                {visibleReports.map((r) => (
                  <article key={r.id} className="recordCard">
                    <div className="row">
                      <div className="recordIcon">
                        <FileText />
                      </div>
                      <div className="grow">
                        {name(r.who, r.patientId)}
                        <small>
                          {r.patientId || 'Walk-in'} · {date(r.at)}
                        </small>
                        <small>
                          {r.name} · {r.id}
                        </small>
                      </div>
                      {pdf(r.id)}
                    </div>
                    {tab === 'Results' ? (
                      values(r)
                    ) : (
                      <details>
                        <summary>
                          View results{' '}
                          <b>
                            {Object.keys(r.values).length}{' '}
                            {Object.keys(r.values).length === 1
                              ? 'test'
                              : 'tests'}
                            <ChevronDown size={16} />
                          </b>
                        </summary>
                        {values(r)}
                      </details>
                    )}
                  </article>
                ))}
              </>
            )}
          </section>
          <small className="recordNote">
            Walk-ins are listed per visit. Only published readings are shown.
            Views and downloads are logged.
          </small>
        </div>
      )}
    </dialog>
  )
}
