import { useState, useEffect, useRef } from 'react'
import {
  RefreshCw,
  X,
  Download,
  FileText,
  UserRound,
  Hospital,
  Microscope,
  ChevronDown,
  LoaderCircle,
} from 'lucide-react'
import {
  type Person,
  type Report,
  type Visit,
  names,
  units,
  roles,
} from './model'
import './patientRecord.css'

type RecordData = {
  person: Person
  status: string
  registered: string
  login: string
  visits: (Pick<Visit, 'id' | 'org' | 'tests' | 'status'> & {
    facility: string
    opened: string
  })[]
  reports: Report[]
}
const date = (value: number | string, time = true) =>
  new Date(value).toLocaleString('en-GB', {
    dateStyle: 'medium',
    timeStyle: time ? 'short' : undefined,
  })
const source = (r: Report) => r.facility || roles[r.org]
async function request(body: object, signal: AbortSignal) {
  const res = await fetch('/api/admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (res.status === 401) location.reload()
  if (!res.ok) {
    const info = await res.json().catch(() => null)
    throw Error(info?.error || 'Could not open this record. Try again.')
  }
  return res
}

export default function PatientRecord({
  patientId,
  close,
}: {
  patientId: string
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [info, update] = useState<RecordData>()
  const [error, say] = useState('')
  const [version, reload] = useState(0)
  const [tab, choose] = useState('Reports')
  const [test, filter] = useState('')
  const [downloading, setDownload] = useState('')
  const [downloadError, showError] = useState('')
  const pending = useRef<AbortController | null>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => {
      pending.current?.abort()
      el.close()
    }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    say('')
    update(undefined)
    showError('')
    request({ action: 'patient', patientId }, controller.signal)
      .then((res) => res.json())
      .then((value) => {
        if (!controller.signal.aborted) update(value)
      })
      .catch((err) => {
        if (!controller.signal.aborted) say(err.message)
      })
    return () => controller.abort()
  }, [patientId, version])
  async function download(reportId: string) {
    if (pending.current) return
    const task = new AbortController()
    pending.current = task
    showError('')
    setDownload(reportId)
    try {
      const res = await request(
        {
          action: 'patient-pdf',
          patientId,
          reportId,
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
        task.signal,
      )
      const blob = await res.blob()
      if (blob.type !== 'application/pdf' || !blob.size)
        throw Error('Could not prepare this PDF. Try again.')
      if (task.signal.aborted) return
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'Hema-Nexus-' + patientId + '-' + reportId + '.pdf'
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch (err) {
      if (!task.signal.aborted)
        showError(
          err instanceof Error ? err.message : 'Download failed. Try again.',
        )
    } finally {
      pending.current = null
      setDownload('')
    }
  }
  function pdf(id: string) {
    const all = id === 'all'
    return (
      <button
        className={all ? 'primary' : 'soft'}
        disabled={!!downloading || !info?.reports.length}
        onClick={() => download(id)}
        aria-label={all ? 'Download all reports' : 'Download report ' + id}
      >
        {downloading === id ? (
          <LoaderCircle className="recordSpin" />
        ) : (
          <Download />
        )}
        {downloading === id
          ? 'Preparing…'
          : all
            ? 'Download all reports'
            : 'PDF'}
      </button>
    )
  }
  const reports = info?.reports ?? []
  const visits = info?.visits ?? []
  const person = info?.person
  const resultCount = reports.reduce(
    (n, r) => n + Object.keys(r.values).length,
    0,
  )
  const tabs = [
    ['Reports', reports.length],
    ['Visits', visits.length],
    ['Results', resultCount],
  ] as const
  const shown = reports.filter((r) => test === '' || r.values[+test] != null)
  return (
    <dialog
      ref={dialog}
      className="patientRecord"
      aria-labelledby="recordTitle"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <div className="recordBar row">
        <h2 id="recordTitle">Patient record</h2>
        <button
          className="round push"
          aria-label="Refresh patient record"
          disabled={!!downloading || (!info && !error)}
          onClick={() => reload((n) => n + 1)}
        >
          <RefreshCw />
        </button>
        <button
          className="round"
          aria-label="Close patient record"
          onClick={close}
        >
          <X />
        </button>
      </div>
      {error ? (
        <div className="recordBody" role="alert">
          {error}{' '}
          <button className="link" onClick={() => reload((n) => n + 1)}>
            Retry
          </button>
        </div>
      ) : !info || !person ? (
        <p className="empty" role="status">
          Loading patient record…
        </p>
      ) : (
        <div className="recordBody">
          <section className="recordHero">
            <div className="row">
              <div className="recordPortrait">
                {person.photo ? (
                  <img src={person.photo} alt="Patient portrait" />
                ) : (
                  <UserRound size={32} />
                )}
              </div>
              <div className="grow">
                <h3>{person.name}</h3>
                <small>{person.patientId}</small>
              </div>
              <div className="recordExport">
                {pdf('all')}
                <small>
                  {reports.length
                    ? 'One PDF · Newest first'
                    : 'No published reports'}
                </small>
              </div>
            </div>
            <dl>
              {[
                ['Username', info.login],
                [
                  'Date of birth',
                  person.dob
                    ? date(person.dob + 'T12:00:00', false)
                    : 'Not supplied',
                ],
                ['Sex', person.sex || 'Not supplied'],
                ['Registered', date(info.registered, false)],
                ['Account', info.status],
              ].map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </section>
          <div className="recordTabs" aria-label="Patient history">
            {tabs.map(([key, n]) => (
              <button
                key={key}
                aria-pressed={key === tab}
                onClick={() => choose(key)}
              >
                {key} <span>{n}</span>
              </button>
            ))}
          </div>
          {downloadError && (
            <div role="alert" className="warning">
              {downloadError}
            </div>
          )}
          <section className="recordList appear" key={tab} aria-label={tab}>
            {tab === 'Visits' ? (
              <>
                {!visits.length && (
                  <p className="empty">No linked facility visits yet.</p>
                )}
                {visits.map((v) => (
                  <div className="recordCard" key={v.id}>
                    <div className="row">
                      <div className="recordIcon">
                        {v.org === 1 ? <Hospital /> : <Microscope />}
                      </div>
                      <div className="grow">
                        <strong>{v.facility || roles[v.org]}</strong>
                        <small>
                          {roles[v.org]} · {date(v.opened)}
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
                      {reports.some((r) => r.id === v.id) && pdf(v.id)}
                    </div>
                  </div>
                ))}
              </>
            ) : tab === 'Results' ? (
              <>
                <div className="between">
                  <strong>Test results</strong>
                  <select
                    value={test}
                    aria-label="Filter by measurement"
                    onChange={(e) => filter(e.target.value)}
                  >
                    <option value="">All measurements</option>
                    {names.map(
                      (name, i) =>
                        reports.some((r) => r.values[i] != null) && (
                          <option key={i} value={i}>
                            {name}
                          </option>
                        ),
                    )}
                  </select>
                </div>
                {!shown.length && (
                  <p className="empty">No published results to show.</p>
                )}
                {shown.map((r) => (
                  <article className="recordCard" key={r.id}>
                    <div className="between">
                      <div className="grow">
                        <strong>{source(r)}</strong>
                        <small>
                          {date(r.at)} · {r.id}
                        </small>
                      </div>
                      {pdf(r.id)}
                    </div>
                    {Object.entries(r.values)
                      .filter(([i]) => test === '' || test === i)
                      .map(([i, v]) => (
                        <div className="recordLine" key={i}>
                          <span>{names[+i]}</span>
                          <b>
                            {v} {units[+i]}
                          </b>
                        </div>
                      ))}
                  </article>
                ))}
              </>
            ) : (
              <>
                {!reports.length && (
                  <p className="empty">
                    Published reports and self-tests will appear here.
                  </p>
                )}
                {reports.map((r) => (
                  <article key={r.id} className="recordCard">
                    <div className="row">
                      <div className="recordIcon">
                        <FileText />
                      </div>
                      <div className="grow">
                        <strong>{r.name}</strong>
                        <small>
                          {source(r)} · {date(r.at)}
                        </small>
                      </div>
                      {pdf(r.id)}
                    </div>
                    <details>
                      <summary>
                        <span>{r.id}</span>
                        <b>
                          {Object.keys(r.values).length}{' '}
                          {Object.keys(r.values).length === 1
                            ? 'test'
                            : 'tests'}{' '}
                          <ChevronDown size={16} />
                        </b>
                      </summary>
                      {Object.entries(r.values).map(([i, v]) => (
                        <div className="recordLine" key={i}>
                          <span>{names[+i]}</span>
                          <b>
                            {v} {units[+i]}
                          </b>
                        </div>
                      ))}
                    </details>
                  </article>
                ))}
              </>
            )}
          </section>
          <small className="recordNote">
            Simulated data · Record views and downloads are logged.
          </small>
        </div>
      )}
    </dialog>
  )
}
