'use client'
import { useEffect, useState, useRef, ReactNode } from 'react'
import { flushSync } from 'react-dom'
import {
  LayoutGrid,
  HeartPulse,
  Files,
  TabletSmartphone,
  Moon,
  Sun,
  Bell,
  ChevronDown,
  ChevronRight,
  CalendarDays,
  QrCode,
  Plus,
  FlaskConical,
  FileText,
  Download,
  ScanLine,
  UserRound,
  Users,
  Building2,
  Hospital,
  Check,
  X,
  History,
  RefreshCw,
  ClipboardList,
  Copy,
  Activity,
  Search,
  ArrowLeftRight,
  Trash2,
  LogOut,
  Info,
} from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { PhotoEditor, usePortrait } from './photo'
import { ExternalLink, Printer } from 'lucide-react'
import { roles, names, units, Report, Visit, seed, Data, day } from './model'
import { Snapshot, Trends, history, date, clock, Icon } from './charts'
import Scanner from './scanner'
const navigation = [
  [
    ['Overview', LayoutGrid],
    ['My health', HeartPulse],
    ['Reports', Files],
    ['Devices', TabletSmartphone],
  ],
  [
    ['Overview', LayoutGrid],
    ['Patients', Users],
    ['Reports', Files],
    ['Devices', TabletSmartphone],
  ],
  [
    ['Overview', LayoutGrid],
    ['Test queue', ClipboardList],
    ['Reports', Files],
    ['Devices', TabletSmartphone],
  ],
] as const
// Match the original artwork in its own coordinates. The gap hides the
// sweep behind the heart, including at the smallest point of its beat.
function EcgSweep() {
  return (
    <svg className="ecgSweep" viewBox="0 0 1172 190" preserveAspectRatio="none">
      <defs>
        <path
          id="ecg-in"
          pathLength="100"
          d="M0 101 H214 C222 101 227 91 236 91 S249 101 258 101 H278 Q281 101 282 104 L290 120 308 30 325 136 337 95 Q338 93 341 96 L346 101 H367 C374 101 379 91 386 91 S398 100 403 101"
        />
        <path
          id="ecg-out"
          pathLength="100"
          d="M829 101 H896 C904 101 909 90 919 90 S933 101 942 101 H960 Q963 101 965 105 L972 120 990 30 1007 136 1018 95 Q1020 92 1023 96 L1028 101 H1055 C1064 101 1068 91 1077 91 S1092 101 1100 101 H1172"
        />
      </defs>
      {['ecg-in', 'ecg-out'].map((id) => (
        <g key={id} className={id}>
          {/* Each tail ends at the moving tip, with a softer trailing edge. */}
          <use
            href={'#' + id}
            strokeDasharray="0 172 28 0"
            strokeWidth="7"
            opacity=".28"
          />
          <use
            href={'#' + id}
            strokeDasharray="0 186 14 0"
            strokeWidth="7"
            opacity=".65"
          />
          <use href={'#' + id} strokeDasharray="0 194 6 0" strokeWidth="8" />
          <use href={'#' + id} strokeDasharray="0.1 199.9" strokeWidth="17" />
          <use
            href={'#' + id}
            strokeDasharray="0.1 199.9"
            strokeWidth="9"
            stroke="var(--tip)"
          />
        </g>
      ))}
    </svg>
  )
}
function Modal({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = ref.current!
    node.showModal()
    return () => node.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="inside">
        <div className="between">
          <h2>{title}</h2>
          <button aria-label="Close" className="round" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
function Values({ values }: { values: Record<number, string> }) {
  return (
    <div>
      {Object.entries(values).map(([key, v]) => (
        <div className="line row" key={key}>
          <Icon i={+key} />
          {names[+key]}
          <b className="push">
            {v} <small>{units[+key]}</small>
          </b>
        </div>
      ))}
    </div>
  )
}
function PDFLinks({ report, org }: { report: Report; org: number }) {
  const params = new URLSearchParams({
    id: report.id,
    workspace: String(org),
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  })
  const file = '/api/report?' + params.toString()
  return (
    <div className="pdfActions">
      <a
        className="primary"
        download={'Hema-Nexus-' + report.id + '.pdf'}
        href={file}
      >
        <Download />
        Download PDF
      </a>
      <div className="row">
        <a
          className="soft"
          href={file + '&view=1'}
          target="_blank"
          rel="noopener noreferrer"
        >
          <ExternalLink />
          Open PDF
        </a>
        <button className="soft" onClick={() => window.print()}>
          <Printer />
          Print
        </button>
      </div>
    </div>
  )
}
function ReportList({
  items,
  open,
}: {
  items: Report[]
  open: (r: Report) => void
}) {
  return items.length ? (
    <div>
      {items.map((r) => (
        <button className="line item" key={r.id} onClick={() => open(r)}>
          <span className="doc">
            <FileText />
          </span>
          <span className="grow">
            <b>{r.name}</b>
            <small>
              {r.org !== 0 ? r.who + ' · ' : ''}
              {date(r.at)}
            </small>
          </span>
          <ChevronRight size={18} className="muted" />
        </button>
      ))}
    </div>
  ) : (
    <p className="empty">No reports to show.</p>
  )
}
const modeIcons = [UserRound, Hospital, Building2]
const labels: Record<string, string> = {
  profile: 'My profile',
  modes: 'Switch workspace',
  access: 'Access history',
  notice: 'Notifications',
  test: 'Start a test',
  scan: 'Scan patient QR',
  confirm: 'Confirm patient',
  visit: 'Visit details',
  register: 'Register walk-in',
  qr: 'My QR code',
  report: 'Test report',
  order: 'Select tests',
  info: 'About this demo',
  reset: 'Reset demo data?',
  logout: 'End this demo session?',
  revoke: 'Revoke QR code?',
  running: 'Test in progress',
}
export default function App() {
  const portrait = usePortrait()
  const [clockOffset, setClockOffset] = useState(0)
  const [org, O] = useState(0),
    [tab, T] = useState(0),
    [modal, M] = useState(''),
    [d, D] = useState<Data>(() => seed(0)),
    [now, N] = useState(0),
    [theme, H] = useState(false),
    [busy, B] = useState(true),
    [ready, R] = useState(false),
    [err, E] = useState(''),
    [pop, P] = useState(false),
    [idx, I] = useState(0),
    [picked, K] = useState<number[]>([]),
    [rid, F] = useState(''),
    [vid, V] = useState(''),
    [q, Q] = useState(''),
    [range, A] = useState(0),
    [alias, L] = useState(''),
    [token, C] = useState(''),
    [consent, S] = useState(false),
    [toast, Z] = useState(''),
    [filter, G] = useState('All')
  const orgRef = useRef(0),
    serial = useRef(0),
    popref = useRef<HTMLDivElement>(null)
  const r = d.reports.find((x) => x.id === rid),
    v = d.visits.find((x) => x.id === vid)
  const nav = navigation[org],
    dateNow = new Date(now),
    hr = dateNow.getHours()
  const newItems =
    d.logs.some((l) => l.at > d.read) || (!d.read && !!d.reports.length)
  const query = (str: string) =>
    str.toLowerCase().includes(q.trim().toLowerCase())
  const open = (m: string) => {
    P(false)
    M(m)
    E('')
    Z('')
    if (m === 'test' || m === 'order') K([])
    if (m === 'profile') L(d.name)
    if (m === 'register') L('')
  }
  const go = (t: number) => {
    open('')
    if (t === 2 && !busy) request('load', {}, orgRef.current)
    T(t)
    Q('')
    A(0)
    G('All')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const showReport = (r: Report) => {
    F(r.id)
    open('report')
  }
  async function request(
    action = 'load',
    args: Record<string, unknown> = {},
    role = org,
  ) {
    const key = ++serial.current
    B(true)
    E('')
    try {
      const res = await fetch('/api/workspace', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          org: role,
          action,
          revision: d.revision,
          ...args,
        }),
      })
      const data = (await res.json()) as Data & {
        error?: string
        serverTime?: number
      }
      if (key !== serial.current) return
      if (!res.ok) {
        if (res.status === 409 || res.status === 422) {
          await request('load', {}, role)
          E(data.error || 'Please try again.')
          return
        }
        throw Error(data.error)
      }
      if (data.serverTime) setClockOffset(data.serverTime - Date.now())
      if (action === 'logout') return data
      D(data)
      R(true)
      N(Date.now())
      return data as Data
    } catch (e) {
      if (key === serial.current)
        E(
          e instanceof Error && e.message.length < 105
            ? e.message
            : 'Could not load the workspace. Check your connection.',
        )
    } finally {
      if (key === serial.current) B(false)
    }
  }
  useEffect(() => {
    N(Date.now())
    let dark = false
    try {
      dark = localStorage.getItem('hema-dark') === 'yes'
    } catch {}
    H(dark)
    document.documentElement.classList.toggle('dark', dark)
    request()
    const close = (e: MouseEvent) => {
      if (!popref.current?.contains(e.target as Node)) P(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') P(false)
    }
    const sync = () => {
      if (!document.hidden && !document.querySelector('dialog[open]'))
        request('load', {}, orgRef.current)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('visibilitychange', sync)
    document.addEventListener('keydown', escape)
    const x = setInterval(() => N(Date.now()), 1000)
    return () => {
      clearInterval(x)
      document.removeEventListener('mousedown', close)
      document.removeEventListener('visibilitychange', sync)
      document.removeEventListener('keydown', escape)
    }
  }, [])
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => Z(''), 3000)
      return () => clearTimeout(t)
    }
  }, [toast])
  function switchRole(n: number) {
    go(0)
    O(n)
    orgRef.current = n
    R(false)
    D({ ...seed(0), reports: [], name: '' })
    request('load', {}, n)
  }
  function toggle(e: React.MouseEvent) {
    const b = e.currentTarget.getBoundingClientRect(),
      x = b.x + b.width / 2,
      y = b.y + b.height / 2
    const flip = () => {
      flushSync(() => H(!theme))
      document.documentElement.classList.toggle('dark', !theme)
      try {
        localStorage.setItem('hema-dark', !theme ? 'yes' : 'no')
      } catch {}
    }
    if (
      !document.startViewTransition ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return flip()
    const tr = document.startViewTransition(flip)
    tr.ready.then(() =>
      document.documentElement.animate(
        {
          clipPath: [
            'circle(0px at ' + x + 'px ' + y + 'px)',
            'circle(' +
              Math.hypot(innerWidth, innerHeight) +
              'px at ' +
              x +
              'px ' +
              y +
              'px)',
          ],
        },
        {
          duration: 620,
          easing: 'cubic-bezier(.2,.7,.25,1)',
          pseudoElement: '::view-transition-new(root)',
        },
      ),
    )
  }
  async function scan(t: string) {
    C(t)
    S(false)
    const res = await request('scan', { token: t })
    if (res?.match) open('confirm')
  }
  async function demoScan(role: number) {
    B(true)
    try {
      // Single-device check-in passes the same opaque value as the visible QR.
      C(d.token)
      S(false)
      const res = await request('scan', { token: d.token }, role)
      if (res?.match) {
        go(0)
        O(role)
        orgRef.current = role
        open('confirm')
      } else {
        await request()
        E('This code has expired or changed. Try the latest code.')
      }
    } catch {
      E('Could not scan that code. Try generating a new one.')
    } finally {
      B(false)
    }
  }
  async function visitAction(action: string) {
    const data = await request(action, {
      id: vid,
      tests: picked,
      token,
      consent,
      name: alias,
    })
    if (!data) return
    if (action === 'register' || action === 'visit') V(data.visits[0].id)
    if (action === 'publish') showReport(data.reports[0])
    else open('visit')
  }
  async function run() {
    open('running')
    const [data] = await Promise.all([
      request('test', { tests: picked }),
      new Promise((r) => setTimeout(r, 1400)),
    ])
    if (data) showReport(data.reports[0])
    else M('test')
  }
  const remaining = Math.max(
    0,
    Math.ceil((d.expires - now - clockOffset) / 1000),
  )
  const myQR = (
    <button
      className="soft"
      onClick={() => {
        open('qr')
        request('show-qr')
      }}
    >
      <QrCode />
      Show QR code
    </button>
  )
  const start = (
    <button className="primary" onClick={() => open('test')}>
      <Plus />
      Start test
    </button>
  )
  const staffButtons = (
    <div className="row actions">
      <button className="primary" onClick={() => open('scan')}>
        <ScanLine />
        Scan patient QR
      </button>
      <button className="soft" onClick={() => open('register')}>
        <Plus />
        Walk-in
      </button>
    </div>
  )
  const segment = (
    <button className="demo" onClick={() => open('modes')}>
      <FlaskConical size={15} />
      {org ? roles[org] + ' demo' : 'Demo mode'}
      <ChevronDown size={14} />
    </button>
  )
  const recent = (
    <section className="panel reports">
      <div className="between">
        <h2>Recent reports</h2>
        <button className="link" onClick={() => go(2)}>
          View all
        </button>
      </div>
      <ReportList items={d.reports.slice(0, 3)} open={showReport} />
    </section>
  )
  const title = org ? roles[org] : d.name.split(' ')[0]
  const visits = d.visits.filter(
    (v) =>
      query(v.who + ' ' + v.id) && (filter === 'All' || filter === v.status),
  )
  const queue = (
    <section className="panel pad">
      <div className="between">
        <h2>{org === 1 ? 'Patient visits' : 'Test queue'}</h2>
        <button
          className="round"
          aria-label="Refresh visits"
          disabled={busy}
          onClick={() => request()}
        >
          <RefreshCw />
        </button>
      </div>
      <div className="row filters">
        <label className="search">
          <Search />
          <input
            placeholder="Search name or visit ID"
            value={q}
            onChange={(e) => Q(e.target.value)}
          />
        </label>
        <div className="select">
          <select
            value={filter}
            aria-label="Visit status"
            onChange={(e) => G(e.target.value)}
          >
            {[
              'All',
              'Waiting',
              'Ordered',
              'Review',
              'Published',
              'Rejected',
            ].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <ChevronDown />
        </div>
      </div>
      {visits.map((v) => (
        <button
          className="item line"
          key={v.id}
          onClick={() => {
            V(v.id)
            open('visit')
          }}
        >
          <span className="doc">
            <UserRound />
          </span>
          <span className="grow">
            <b>{v.who}</b>
            <small>
              {v.id} · {date(v.at)}
            </small>
          </span>
          <small className="status">{v.status}</small>
          <ChevronRight size={17} />
        </button>
      ))}
      {!visits.length && (
        <p className="empty">
          {d.visits.length
            ? 'No matching visits.'
            : 'Scan a patient QR or register a walk-in to start a visit.'}
        </p>
      )}
    </section>
  )
  const logs = d.logs.filter((x) =>
    modal === 'access' ? x.title.includes('QR') : true,
  )
  return (
    <>
      <header>
        <div className="wrap top">
          <button className="brand" onClick={() => go(0)}>
            <img src="/favicon.svg" alt="" />
            Hema<span>Nexus</span>
          </button>
          <nav>
            {nav.map(([label, Ic], n) => (
              <button
                key={n}
                className={tab === n ? 'selected' : ''}
                aria-current={tab === n ? 'page' : undefined}
                onClick={() => go(n)}
              >
                <Ic />
                {label}
              </button>
            ))}
          </nav>
          <div className="row tools">
            <button
              className="round theme"
              onClick={toggle}
              aria-label={theme ? 'Light mode' : 'Dark mode'}
            >
              {theme ? <Sun /> : <Moon />}
            </button>
            <button
              className="round"
              aria-label="Notifications"
              onClick={() => {
                open('notice')
                request('read')
              }}
            >
              <Bell />
              {ready && newItems && <em />}
            </button>
            <div className="profile" ref={popref}>
              <button
                aria-label="Account and workspaces"
                className="avatar"
                onClick={() => P(!pop)}
              >
                <img src={org ? '/avatar.webp' : portrait.url} alt="" />
                <ChevronDown size={16} />
              </button>
              {pop && (
                <div className="popup stack">
                  <strong>{org ? roles[org] : d.name}</strong>
                  {!org && (
                    <button onClick={() => open('profile')}>
                      <UserRound />
                      My profile
                    </button>
                  )}
                  {!org && myQR}
                  <button onClick={() => open('modes')}>
                    <ArrowLeftRight />
                    Switch workspace
                  </button>
                  <button onClick={() => open('access')}>
                    <History />
                    Access history
                  </button>
                  <button onClick={() => open('info')}>
                    <Info />
                    About demo
                  </button>
                  <button onClick={() => open('logout')}>
                    <LogOut />
                    End demo session
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>
      <main className="wrap" key={org + '-' + tab}>
        {err && !modal && (
          <div className="warning">
            {err}
            <button onClick={() => request()}>Retry</button>
          </div>
        )}
        {!ready ? (
          <div className="loading">
            {busy ? 'Opening Hema Nexus…' : 'Workspace unavailable'}
          </div>
        ) : (
          <>
            {tab === 0 && (
              <>
                <section className="hero">
                  <div className="heroArt" aria-hidden="true">
                    <div className="heartScene">
                      <EcgSweep />
                    </div>
                  </div>
                  <div className="heroCopy">
                    <div className="dateline">
                      <CalendarDays size={17} />
                      {dateNow.toLocaleDateString('en-GB', {
                        weekday: 'long',
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      })}
                    </div>
                    <h1>
                      {org ? (
                        title + ' overview'
                      ) : (
                        <>
                          Good{' '}
                          {hr < 12
                            ? 'morning'
                            : hr < 17
                              ? 'afternoon'
                              : 'evening'}
                          , <span>{title}</span>
                        </>
                      )}
                    </h1>
                    {org ? (
                      staffButtons
                    ) : (
                      <div className="row actions">
                        {start}
                        {myQR}
                      </div>
                    )}
                  </div>
                </section>
                <div className="between sectionTitle">
                  <div className="row">
                    <h2>{org ? 'Visit summary' : 'Health snapshot'}</h2>
                    {segment}
                  </div>
                  <button className="link" onClick={() => go(1)}>
                    View all
                    <ChevronRight />
                  </button>
                </div>
                {!org ? (
                  <>
                    <div className="metrics">
                      {[0, 1, 2, 3].map((i) => (
                        <Snapshot
                          key={i}
                          d={d}
                          i={i}
                          open={() => {
                            I(i)
                            open('metric')
                          }}
                        />
                      ))}
                    </div>
                    <div className="columns">
                      <Trends d={d} i={idx} setI={I} />
                      {recent}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="metrics">
                      {['Waiting', 'Ordered', 'Review', 'Published'].map(
                        (s, i) => (
                          <button
                            className="panel pad stat"
                            key={s}
                            onClick={() => {
                              go(1)
                              G(s)
                            }}
                          >
                            <div className="row">
                              <Icon i={i} />
                              {s}
                            </div>
                            <h2>
                              {d.visits.filter((v) => v.status === s).length}
                            </h2>
                          </button>
                        ),
                      )}
                    </div>
                    <div className="columns">
                      {queue}
                      {recent}
                    </div>
                  </>
                )}
              </>
            )}
            {tab !== 0 && (
              <div className="between pagehead">
                <h1>{nav[tab][0]}</h1>
                {segment}
              </div>
            )}
            {tab === 1 &&
              (!org ? (
                <>
                  <div className="between sectionTitle">
                    <h2>All measurements</h2>
                    {start}
                  </div>
                  <div className="metrics">
                    {names.map((s, i) => (
                      <Snapshot
                        key={s}
                        d={d}
                        i={i}
                        open={() => {
                          I(i)
                          open('metric')
                        }}
                      />
                    ))}
                  </div>
                </>
              ) : (
                <div className="stack">
                  {staffButtons}
                  {queue}
                </div>
              ))}
            {tab === 2 && (
              <section className="panel pad">
                <div className="row filters">
                  <label className="search">
                    <Search />
                    <input
                      placeholder="Search reports"
                      value={q}
                      onChange={(e) => Q(e.target.value)}
                    />
                  </label>
                  <div className="select">
                    <select
                      aria-label="Report period"
                      value={range}
                      onChange={(e) => A(+e.target.value)}
                    >
                      <option value={0}>All dates</option>
                      <option value={7}>Last 7 days</option>
                      <option value={30}>Last 30 days</option>
                    </select>
                    <ChevronDown />
                  </div>
                  <button
                    className="round"
                    aria-label="Refresh reports"
                    onClick={() => request()}
                  >
                    <RefreshCw />
                  </button>
                </div>
                <ReportList
                  items={d.reports.filter(
                    (r) =>
                      (!range || r.at > now - range * day) &&
                      query(
                        r.name +
                          ' ' +
                          r.id +
                          ' ' +
                          r.who +
                          ' ' +
                          Object.keys(r.values)
                            .map((k) => names[+k])
                            .join(' '),
                      ),
                  )}
                  open={showReport}
                />
                {d.reports.length > 0 && (
                  <a
                    className="soft"
                    style={{ marginTop: 16 }}
                    href={'/api/results.csv?workspace=' + org}
                    download
                  >
                    <Download /> Export all results (CSV)
                  </a>
                )}
              </section>
            )}
            {tab === 3 && (
              <section className="panel device">
                <img
                  src="/device.webp"
                  alt="Hema Nexus multi-test device with touchscreen and blood pressure cuff"
                />
                <div className="stack">
                  <span className="status">No device connected</span>
                  <h2>Hema Nexus</h2>
                  <p>
                    Explore the test workflow with the simulator. Physical
                    device pairing isn’t available in this demo.
                  </p>
                  <div className="row">{org ? staffButtons : start}</div>
                  <h3>Simulated measurements</h3>
                  <div className="tags">
                    {names.map((n) => (
                      <span key={n}>{n}</span>
                    ))}
                  </div>
                </div>
              </section>
            )}
            <footer>
              <button onClick={() => open('modes')}>
                <ArrowLeftRight />
                {roles[org]} workspace
              </button>
              <button onClick={() => open('info')}>
                <Info />
                Simulated data only
              </button>
            </footer>
          </>
        )}
      </main>
      {modal && (
        <Modal
          key={modal}
          title={modal === 'metric' ? names[idx] : labels[modal]}
          close={() => {
            if (modal !== 'running' && !busy) open('')
          }}
        >
          {err && (
            <div className="warning" role="alert">
              {err}
            </div>
          )}
          {toast && (
            <p role="status" className="status">
              {toast}
            </p>
          )}
          {modal === 'modes' && (
            <>
              <p>
                Try each side of a visit with demo data. Only use fictional
                information.
              </p>
              {roles.map((role, i) => {
                const Ic = modeIcons[i]
                return (
                  <button
                    className="line item"
                    key={role}
                    onClick={() => switchRole(i)}
                  >
                    <span className="doc">
                      <Ic />
                    </span>
                    <span className="grow">
                      <b>{role}</b>
                      <small>
                        {
                          [
                            'Health ID, tests and reports',
                            'Patient intake and report review',
                            'Walk-ins and test queue',
                          ][i]
                        }
                      </small>
                    </span>
                    {i === org ? <Check /> : <ChevronRight />}
                  </button>
                )
              })}
            </>
          )}
          {modal === 'info' && (
            <>
              <p>
                Your browser has a 30-day demo session. All measurements, users,
                facilities and visits are simulated. Use fictional data only.
                Demo names, visits, activity and results are stored in
                PostgreSQL. The project owner can review demo records in private
                lists. Photos stay in this browser.
              </p>
              <p>
                On a second device or in this browser, switch to a staff
                workspace to scan a patient QR or paste its token. After
                publication, refresh Reports on the patient device to collect
                the result within seven days.
              </p>
              <button className="primary" onClick={() => open('modes')}>
                Switch workspace
              </button>
              {org === 0 && (
                <button className="soft" onClick={() => open('reset')}>
                  <Trash2 />
                  Reset demo data
                </button>
              )}
            </>
          )}
          {modal === 'logout' && (
            <>
              <p>
                This removes your demo records and local photo from this
                session. Reports already shared with another browser may remain
                there.
              </p>
              <button
                className="primary"
                disabled={busy}
                onClick={async () => {
                  if (await request('logout')) {
                    try {
                      localStorage.removeItem('hn-portrait')
                    } catch {}
                    location.reload()
                  }
                }}
              >
                End session and clear data
              </button>
              <button className="soft" onClick={() => open('')}>
                Cancel
              </button>
            </>
          )}
          {modal === 'reset' && (
            <>
              <p>
                This clears all simulated visits, reports and QR activity across
                your three demo workspaces and restores the sample records.
              </p>
              <button
                className="primary"
                disabled={busy}
                onClick={async () => {
                  if (await request('reset')) {
                    go(0)
                    I(0)
                  }
                }}
              >
                Reset demo data
              </button>
              <button className="soft" onClick={() => open('')}>
                Cancel
              </button>
            </>
          )}
          {modal === 'profile' && (
            <>
              <PhotoEditor portrait={portrait} />
              <small>Patient · {d.patientId} · Demo</small>
              <small>Photos stay in this browser. Use a fictional name.</small>
              <label>
                Display name
                <input
                  maxLength={41}
                  value={alias}
                  onChange={(e) => L(e.target.value)}
                />
              </label>
              <button
                className="primary"
                disabled={busy || alias === d.name}
                onClick={async () => {
                  if (await request('profile', { name: alias })) open('')
                }}
              >
                Save name
              </button>
              {myQR}
              <button className="soft" onClick={() => open('access')}>
                Access history
              </button>
            </>
          )}
          {modal === 'qr' && (
            <div className="center stack">
              <b>
                {d.name} · {d.patientId}
              </b>
              {busy && !d.token ? (
                <p>Loading your code…</p>
              ) : d.token && remaining > 0 ? (
                <>
                  <div className="qr">
                    <QRCodeSVG
                      id="patientQR"
                      value={d.token}
                      level="M"
                      size={244}
                      role="img"
                      title="Patient check-in QR code"
                      bgColor="#ffffff"
                      fgColor="#000000"
                      marginSize={4}
                    />
                  </div>
                  <strong>
                    Expires in {Math.floor(remaining / 60)}:
                    {String(remaining % 60).padStart(2, '0')}
                  </strong>
                  <p>
                    Scan in the Hospital or Centre workspace for one visit. Only
                    your demo name and ID are shared. Close this window and
                    refresh Reports after publication.
                  </p>
                  <div className="demotry">
                    <b>Try a demo check-in</b>
                    <div className="row">
                      <button
                        className="soft"
                        disabled={busy}
                        onClick={() => demoScan(1)}
                      >
                        <Hospital />
                        Hospital
                      </button>
                      <button
                        className="soft"
                        disabled={busy}
                        onClick={() => demoScan(2)}
                      >
                        <Building2 />
                        Centre
                      </button>
                    </div>
                  </div>
                  <div className="row">
                    <button
                      className="link"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(d.token)
                          Z('Token copied')
                        } catch {
                          window.prompt('Copy this demo token', d.token)
                        }
                      }}
                    >
                      <Copy />
                      Copy token
                    </button>
                    <button className="link" onClick={() => open('revoke')}>
                      Revoke
                    </button>
                  </div>
                </>
              ) : (
                <p>
                  {d.token
                    ? 'This code has expired. Generate a new QR below.'
                    : 'Your QR is inactive. Generate a new QR below.'}
                </p>
              )}
              <button
                className="primary"
                disabled={busy}
                onClick={() => request('rotate')}
              >
                <RefreshCw />
                Generate new QR
              </button>
              <button className="link" onClick={() => open('access')}>
                Access history
              </button>
            </div>
          )}
          {modal === 'revoke' && (
            <>
              <p>
                The current QR code will immediately stop working. You can
                generate a fresh one anytime.
              </p>
              <button
                disabled={busy}
                className="primary"
                onClick={async () => {
                  if (await request('revoke')) open('qr')
                }}
              >
                Revoke code
              </button>
            </>
          )}
          {(modal === 'notice' || modal === 'access') && (
            <div className="scroll">
              {logs.map((l, i) => (
                <div className="line row" key={i}>
                  <Activity size={19} />
                  <div>
                    <b>{l.title}</b>
                    <small>
                      {date(l.at)} · {clock(l.at)}
                    </small>
                  </div>
                </div>
              ))}
              {modal === 'notice' && (
                <ReportList items={d.reports.slice(0, 3)} open={showReport} />
              )}
              {modal === 'access' && !logs.length && <p>No QR activity yet.</p>}
            </div>
          )}
          {modal === 'report' && r && (
            <>
              <h2 className="printHeading">Hema Nexus</h2>
              <span className="status">Simulated report</span>
              <h3>{r.name}</h3>
              <p>
                {r.who} · {r.id}
                <br />
                {date(r.at)} · {clock(r.at)} · {roles[r.org]} simulator
              </p>
              <Values values={r.values} />
              <p>For demonstration only. Do not use for medical decisions.</p>
              <PDFLinks report={r} org={org} />
            </>
          )}
          {modal === 'metric' && (
            <>
              <p>Simulated measurements · {units[idx]}</p>
              <Trends d={d} i={idx} setI={I} />
              <h3>Reading history</h3>
              <div className="scroll">
                {history(d, idx)
                  .reverse()
                  .map((a, i) => (
                    <div className="line between" key={i}>
                      <small>
                        {date(a.at)} · {clock(a.at)}
                      </small>
                      <b>
                        {a.v} {units[idx]}
                      </b>
                    </div>
                  ))}
              </div>
            </>
          )}
          {(modal === 'test' || modal === 'order') && (
            <>
              <p>
                {modal === 'test' ? d.name : v?.who} · Simulator only. No
                physical samples needed.
              </p>
              <div className="choices">
                {names.map((s, i) => (
                  <button
                    aria-pressed={picked.includes(i)}
                    key={s}
                    onClick={() =>
                      K(
                        picked.includes(i)
                          ? picked.filter((x) => x !== i)
                          : [...picked, i],
                      )
                    }
                  >
                    <Icon i={i} />
                    {s}
                    {picked.includes(i) && <Check size={15} />}
                  </button>
                ))}
              </div>
              <button
                className="primary"
                disabled={!picked.length || busy}
                onClick={() =>
                  modal === 'test' ? run() : visitAction('order')
                }
              >
                {modal === 'test' ? 'Run simulation' : 'Place order'}
                {picked.length ? ' (' + picked.length + ')' : ''}
              </button>
            </>
          )}
          {modal === 'running' && (
            <div className="center stack">
              <HeartPulse className="beat" size={60} />
              <p>Generating simulated readings…</p>
            </div>
          )}
          {modal === 'scan' && <Scanner scan={scan} busy={busy} />}
          {modal === 'confirm' && (
            <>
              <strong>
                {d.match} · {d.matchId}
              </strong>
              <p>
                Opening a visit shares only this visit’s published report with
                the linked demo patient.
              </p>
              <label className="row">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => S(e.target.checked)}
                />
                I confirmed patient identity and consent.
              </label>
              <button
                className="primary"
                disabled={busy || !consent}
                onClick={() => visitAction('visit')}
              >
                Open visit
              </button>
            </>
          )}
          {modal === 'register' && (
            <>
              <label>
                Fictional patient name
                <input
                  maxLength={41}
                  value={alias}
                  placeholder="Demo name"
                  onChange={(e) => L(e.target.value)}
                />
              </label>
              <p>
                Walk-in reports stay in this facility. Use QR check-in to link a
                patient account.
              </p>
              <button
                className="primary"
                disabled={busy || alias.trim().length < 2}
                onClick={() => visitAction('register')}
              >
                Register visit
              </button>
            </>
          )}
          {modal === 'visit' && v && (
            <>
              <span className="status">{v.status}</span>
              <h3>{v.who}</h3>
              <p>
                {v.id} · {date(v.at)} · {clock(v.at)}
              </p>
              {v.values ? (
                <>
                  <p>Simulated results</p>
                  <Values values={v.values} />
                </>
              ) : (
                v.tests.map((i) => <b key={i}>{names[i]}</b>)
              )}
              {v.status === 'Waiting' && (
                <button className="primary" onClick={() => open('order')}>
                  Select tests
                </button>
              )}
              {v.status === 'Ordered' && (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => visitAction('run')}
                >
                  Run simulation
                </button>
              )}
              {v.status === 'Review' && (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => visitAction('publish')}
                >
                  Approve and publish demo report
                </button>
              )}
              {v.status === 'Published' ? (
                <button
                  className="primary"
                  onClick={() =>
                    showReport(d.reports.find((r) => r.id === v.id)!)
                  }
                >
                  Open report
                </button>
              ) : (
                v.status !== 'Rejected' && (
                  <button
                    className="soft"
                    disabled={busy}
                    onClick={() => {
                      if (
                        confirm(
                          'Reject this demo visit? No report will be published.',
                        )
                      )
                        visitAction('reject')
                    }}
                  >
                    Reject visit
                  </button>
                )
              )}
            </>
          )}
        </Modal>
      )}
    </>
  )
}
