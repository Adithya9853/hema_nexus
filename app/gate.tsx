import { useState, useEffect, type FormEvent } from 'react'
import {
  UserRound,
  Hospital,
  Microscope,
  ShieldCheck,
  ArrowRight,
  Eye,
  EyeOff,
  BookOpen,
  LockKeyhole,
  Moon,
  Sun,
  Check,
  RefreshCw,
  LogOut,
  Shield,
  ChevronRight,
} from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import App from './page'
import PatientRecord from './PatientRecord'
import FacilityRecord from './FacilityRecord'
import { type User } from './model'
import './gate.css'
const labels = ['Patient', 'Hospital', 'Diagnostic centre', 'Admin']
const icons = [UserRound, Hospital, Microscope, ShieldCheck]
async function post(body: object, path = 'auth') {
  const res = await fetch('/api/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (res.status === 401 && path !== 'auth') location.reload()
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Please try again.')
  return data
}
export async function signout() {
  await post({ action: 'logout' })
  try {
    localStorage.setItem('hn-session-event', String(Date.now()))
  } catch {}
  location.replace('/')
}
export const guide = (
  <a href="/manual.html" target="_blank" rel="noopener" className="handbook">
    <BookOpen size={17} />
    User manual
  </a>
)
function Mode() {
  const [dark, set] = useState(
    document.documentElement.classList.contains('dark'),
  )
  return (
    <button
      className="round"
      aria-label={dark ? 'Light mode' : 'Dark mode'}
      onClick={(e) => {
        const { x, y, width, height } = e.currentTarget.getBoundingClientRect()
        const change = () => {
          document.documentElement.classList.toggle('dark', !dark)
          set(!dark)
          try {
            localStorage.setItem('hema-dark', dark ? 'no' : 'yes')
          } catch {}
        }
        if (
          !document.startViewTransition ||
          matchMedia('(prefers-reduced-motion: reduce)').matches
        )
          change()
        else
          document.startViewTransition(change).ready.then(() =>
            document.documentElement.animate(
              {
                clipPath: [
                  'circle(0 at ' +
                    (x + width / 2) +
                    'px ' +
                    (y + height / 2) +
                    'px)',
                  'circle(150vmax at ' +
                    (x + width / 2) +
                    'px ' +
                    (y + height / 2) +
                    'px)',
                ],
              },
              {
                duration: 550,
                easing: 'ease-out',
                pseudoElement: '::view-transition-new(root)',
              },
            ),
          )
      }}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  )
}
function Brand() {
  return (
    <div className="hnword">
      <img src="/favicon.svg" alt="" />
      Hema<span>Nexus</span>
    </div>
  )
}
function Visual() {
  return (
    <aside className="welcomeArt">
      <Brand />
      <div className="orbital" aria-hidden="true">
        <i />
        <i />
        <i />
        <svg viewBox="0 0 560 200" fill="none">
          <path
            id="pulseLine"
            d="M0 105 H60 Q72 105 80 98 T101 105 H124 L135 81 146 125 167 32 188 163 205 85 220 105 H324 L348 105 360 93 374 114 392 55 412 146 426 93 442 105 H469 Q479 95 492 105 H560"
          />
          <use
            href="#pulseLine"
            stroke="#73ddff"
            strokeWidth="1.4"
            opacity=".6"
          />
          <use
            href="#pulseLine"
            className="litPath"
            stroke="#d1faff"
            strokeWidth="3"
          />
        </svg>
        <div className="glass">
          <img src="/favicon.svg" alt="" />
        </div>
      </div>
      <div className="artText">
        <h2>
          One prick.
          <br />
          <span>Multiple insights.</span>
        </h2>
        <p>From check-in to results, keep your health records together.</p>
      </div>
    </aside>
  )
}
function makeSeed() {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  return Array.from(
    crypto.getRandomValues(new Uint8Array(32)),
    (n) => alphabet[n % 32],
  ).join('')
}
function Login({ enter }: { enter: (a: User) => void }) {
  const [role, select] = useState(0),
    [mode, setMode] = useState('signin'),
    [busy, setBusy] = useState(false),
    [error, say] = useState(''),
    [show, showPass] = useState(false),
    [showOTP, setOTP] = useState(false),
    [secret, changeSecret] = useState(makeSeed),
    [username, setUsername] = useState(''),
    [receipt, setReceipt] = useState<{ id: string; recovery?: string } | null>(
      null,
    )
  const signin = mode === 'signin',
    signup = mode === 'signup',
    factor = role !== 0 || showOTP
  function change(next: string, n = role) {
    select(n)
    setMode(next)
    say('')
    showPass(false)
    setReceipt(null)
    setOTP(false)
    changeSecret(makeSeed())
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    say('')
    setBusy(true)
    const fields = Object.fromEntries(new FormData(e.currentTarget))
    try {
      if (!signin && fields.password !== fields.confirm)
        throw Error('The passphrases do not match.')
      const data = await post({
        ...fields,
        username,
        action: mode,
        role,
        factor: !signin && factor ? secret : undefined,
      })
      if (data.account) {
        try {
          localStorage.setItem('hn-session-event', String(Date.now()))
        } catch {}
        enter(data.account)
      } else setReceipt(data)
    } catch (err) {
      say(err instanceof Error ? err.message : 'Try again.')
    } finally {
      setBusy(false)
    }
  }
  const otpUrl =
    'otpauth://totp/Hema%20Nexus:' +
    encodeURIComponent(username || labels[role]) +
    '?secret=' +
    secret +
    '&issuer=Hema%20Nexus&digits=6&period=30'
  return (
    <main className="gateway">
      <Visual />
      <section className="portal">
        <div className="utility">
          <span className="mobileLogo">
            <Brand />
          </span>
          {guide}
          <Mode />
        </div>
        <div className="formWell">
          {receipt ? (
            <div className="stack appear">
              <Check className="approvedMark" />
              <h1>
                {receipt.recovery
                  ? 'Save your recovery key'
                  : 'Approval pending'}
              </h1>
              {receipt.recovery && (
                <>
                  <p>
                    Keep this single-use key in a password manager. It can reset
                    your password and authenticator. It won’t be shown again.
                  </p>
                  <code className="keyBox">{receipt.recovery}</code>
                </>
              )}
              {role === 3 ? (
                <>
                  <strong>Owner enrollment ID</strong>
                  <code className="keyBox">{receipt.id}</code>
                  <p>
                    Use this non-secret ID to activate the owner in Netlify. See
                    the admin section of the manual. Keep your recovery key
                    private.
                  </p>
                </>
              ) : role !== 0 ? (
                <p>
                  Ask the owner to approve your facility username{' '}
                  <b>{username}</b> after verifying your identity.
                </p>
              ) : null}
              <button className="primary" onClick={() => change('signin')}>
                {receipt.recovery
                  ? 'I saved my key · Sign in'
                  : 'Back to sign in'}
              </button>
            </div>
          ) : (
            <>
              <div className="roleTabs">
                {labels.map((label, i) => {
                  const Symbol = icons[i]
                  return (
                    <button
                      key={i}
                      disabled={busy}
                      aria-pressed={i === role}
                      onClick={() => change('signin', i)}
                    >
                      <Symbol />
                      {label}
                    </button>
                  )
                })}
              </div>
              <form
                method="post"
                onSubmit={submit}
                className="entry appear"
                key={mode + role}
              >
                <div>
                  <h1>
                    {signin
                      ? labels[role] + ' sign in'
                      : signup
                        ? role === 0
                          ? 'Create patient account'
                          : role === 3
                            ? 'Owner enrollment'
                            : 'Request facility access'
                        : 'Recover account'}
                  </h1>
                  <p>
                    {signin
                      ? [
                          'Open your health dashboard and reports.',
                          'Manage patient visits and reports.',
                          'Manage your test queue and results.',
                          'Manage accounts and review activity.',
                        ][role]
                      : signup
                        ? 'Use fictional information only.'
                        : 'Use your single-use recovery key and a new passphrase.'}
                  </p>
                </div>
                {signup && (
                  <label>
                    {role === 0
                      ? 'Display name'
                      : role === 3
                        ? 'Admin name'
                        : 'Facility name'}
                    <input
                      required
                      name="name"
                      minLength={2}
                      maxLength={41}
                      autoComplete="off"
                      placeholder={
                        role === 0 ? 'Demo patient name' : 'Display name'
                      }
                    />
                  </label>
                )}
                <label>
                  Username
                  <input
                    name="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    minLength={4}
                    maxLength={40}
                    pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{3,39}"
                    autoComplete="username"
                    autoCapitalize="none"
                    required
                    placeholder={
                      signin
                        ? 'Your username'
                        : 'Letters, numbers, dots, _ or -'
                    }
                  />
                </label>
                {mode === 'recover' && (
                  <label>
                    Recovery key
                    <input
                      type="password"
                      required
                      name="recovery"
                      autoComplete="off"
                    />
                  </label>
                )}
                <label>
                  {signin ? 'Passphrase' : 'New passphrase'}
                  <span className="secretInput">
                    <input
                      type={show ? 'text' : 'password'}
                      required
                      minLength={signin ? 1 : 15}
                      maxLength={128}
                      autoComplete={
                        signin ? 'current-password' : 'new-password'
                      }
                      name="password"
                      placeholder={
                        signin ? 'Your passphrase' : 'At least 15 characters'
                      }
                    />
                    <button
                      aria-label={show ? 'Hide passphrase' : 'Show passphrase'}
                      type="button"
                      onClick={() => showPass(!show)}
                    >
                      {show ? <EyeOff /> : <Eye />}
                    </button>
                  </span>
                </label>
                {!signin && (
                  <label>
                    Confirm passphrase
                    <input
                      type="password"
                      required
                      minLength={15}
                      maxLength={128}
                      autoComplete="new-password"
                      name="confirm"
                    />
                  </label>
                )}
                {!role && (
                  <label className="row otpChoice">
                    <input
                      type="checkbox"
                      checked={showOTP}
                      onChange={(e) => setOTP(e.target.checked)}
                    />
                    {signin
                      ? 'I use an authenticator app'
                      : 'Add two-step verification (recommended)'}
                  </label>
                )}
                {factor && !signin && (
                  <div className="setupBlock">
                    <b>Set up your authenticator</b>
                    <small>
                      Scan this setup QR in your authenticator app, or enter the
                      secret below. Keep it private.
                    </small>
                    <QRCodeSVG
                      value={otpUrl}
                      marginSize={4}
                      size={172}
                      title="Authenticator setup"
                    />
                    <code>{secret}</code>
                  </div>
                )}
                {factor && (
                  <label>
                    Authenticator code
                    <input
                      name="otp"
                      autoComplete="one-time-code"
                      inputMode="numeric"
                      maxLength={6}
                      pattern="[0-9]{6}"
                      required
                      placeholder="6 digits"
                    />
                  </label>
                )}
                {error && (
                  <div role="alert" className="warning">
                    {error}
                  </div>
                )}
                <button className="primary" type="submit" disabled={busy}>
                  {busy
                    ? 'Please wait…'
                    : signin
                      ? 'Sign in'
                      : signup
                        ? role
                          ? 'Request access'
                          : 'Create account'
                        : 'Reset credentials'}
                  <ArrowRight />
                </button>
                <div className="between linkbox">
                  {signin ? (
                    <>
                      <button
                        type="button"
                        className="link"
                        onClick={() => change('signup')}
                      >
                        {
                          [
                            'Create account',
                            'Request access',
                            'Request access',
                            'Enroll owner',
                          ][role]
                        }
                      </button>
                      <button
                        type="button"
                        className="link"
                        onClick={() => change('recover')}
                      >
                        Forgot passphrase?
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="link"
                      onClick={() => change('signin')}
                    >
                      Back to sign in
                    </button>
                  )}
                </div>
              </form>
            </>
          )}
        </div>
        <small className="privacyLine">
          <ShieldCheck />
          Demo environment · Use fictional data only
        </small>
      </section>
    </main>
  )
}
function Admin() {
  const [patientId, openPatient] = useState('')
  const [facilityId, openFacility] = useState('')
  const facilityKey = (row: Record<string, any>) =>
    view === 'accounts' && [1, 2].includes(row.role) ? row.id : row.facility_id
  const selectRow = (r: Record<string, any>) => {
    if (linked(r)) openPatient(r.patient_id)
    else if (facilityKey(r)) openFacility(facilityKey(r))
  }

  const linked = (row: Record<string, any>) =>
    ['accounts', 'visits', 'results', 'reports'].includes(view) &&
    typeof row.patient_id === 'string' &&
    /^HN-[A-F0-9]{16}$/.test(row.patient_id)

  const [view, setView] = useState('accounts'),
    [page, setPage] = useState(0),
    [query, Q] = useState(''),
    [search, S] = useState(''),
    [version, refresh] = useState(0),
    [err, E] = useState(''),
    [busy, B] = useState(false)
  const [data, D] = useState<{
    stats: Record<string, number>
    rows: Record<string, any>[]
    more: boolean
  }>()
  useEffect(() => {
    let current = true
    D(undefined)
    E('')
    post({ action: 'list', view, page, search }, 'admin')
      .then((d) => {
        if (current) D(d)
      })
      .catch((e) => {
        if (current) E(e.message)
      })
    return () => {
      current = false
    }
  }, [view, page, search, version])
  const nameColumn = view === 'accounts' ? 'name' : 'patient_name'
  const keys = Object.keys(data?.rows[0] ?? {})
  const columns = [
    ...(keys.includes(nameColumn) ? [nameColumn] : []),
    ...keys.filter(
      (k) =>
        k !== 'facility_id' &&
        k !== nameColumn &&
        (view !== 'accounts' || k !== 'id'),
    ),
  ]
  async function manage(target: string, command: string, name: string) {
    if (
      !confirm(
        command +
          ' · ' +
          name +
          '? This will end active sessions for this account.',
      )
    )
      return
    B(true)
    E('')
    try {
      await post({ action: 'manage', target, command }, 'admin')
      refresh((n) => n + 1)
    } catch (e) {
      E((e as Error).message)
    } finally {
      B(false)
    }
  }
  return (
    <div className="control">
      <div className="wrap">
        <div className="between">
          <Brand />
          {guide}
          <Mode />
          <button
            className="soft"
            onClick={() => signout().catch((e) => E(e.message))}
          >
            <LogOut />
            Sign out
          </button>
        </div>
        {facilityId && (
          <FacilityRecord
            key={facilityId}
            facilityId={facilityId}
            openPatient={openPatient}
            close={() => openFacility('')}
          />
        )}
        {patientId && (
          <PatientRecord
            key={patientId}
            patientId={patientId}
            close={() => openPatient('')}
          />
        )}
        <h1>Admin dashboard</h1>
        <p>Demo records · Verify facilities independently before approval.</p>
        <div className="counts">
          {['patients', 'facilities', 'pending', 'reports'].map((k) => (
            <div className="panel pad" key={k}>
              <small>{k}</small>
              <h2>{data?.stats[k] ?? '–'}</h2>
            </div>
          ))}
        </div>
        <div className="panel pad">
          <div className="listTabs">
            {['accounts', 'visits', 'reports', 'results', 'activity'].map(
              (k) => (
                <button
                  key={k}
                  aria-pressed={view === k}
                  onClick={() => {
                    setView(k)
                    setPage(0)
                    S('')
                    Q('')
                  }}
                >
                  {k}
                </button>
              ),
            )}
          </div>
          <form
            className="row adminsearch"
            onSubmit={(e) => {
              e.preventDefault()
              S(query)
              setPage(0)
            }}
          >
            <input
              aria-label="Search records"
              placeholder="Search names, IDs or status"
              value={query}
              onChange={(e) => Q(e.target.value)}
            />
            <button className="primary">Search</button>
            <button
              type="button"
              aria-label="Refresh"
              className="round"
              onClick={() => refresh((n) => n + 1)}
            >
              <RefreshCw />
            </button>
          </form>
          {err && <p className="warning">{err}</p>}
          {data?.rows.length ? (
            <div className="tableBox">
              <table>
                <thead>
                  <tr>
                    {columns.map((k) => (
                      <th key={k}>{k.replaceAll('_', ' ')}</th>
                    ))}
                    {view === 'accounts' && <th>Controls</th>}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r, i) => (
                    <tr
                      key={i}
                      className={
                        linked(r) || facilityKey(r) ? 'patientRow' : undefined
                      }
                      onClick={
                        linked(r) || facilityKey(r)
                          ? () => selectRow(r)
                          : undefined
                      }
                    >
                      {columns.map((k) => {
                        const v = r[k]
                        return (
                          <td key={k}>
                            {facilityKey(r) &&
                            k ===
                              (view === 'accounts' ? 'name' : 'facility') ? (
                              <button
                                className="recordLink facilityLink"
                                aria-label={'Open facility record for ' + v}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  openFacility(facilityKey(r))
                                }}
                              >
                                {r.role === 2 ? <Microscope /> : <Hospital />}
                                {v}
                                <ChevronRight />
                              </button>
                            ) : k === nameColumn && linked(r) ? (
                              <button
                                className="recordLink"
                                aria-label={
                                  'Open patient record for ' +
                                  v +
                                  ' ' +
                                  r.patient_id
                                }
                                onClick={(e) => {
                                  e.stopPropagation()
                                  openPatient(r.patient_id)
                                }}
                              >
                                <UserRound />
                                {v}
                                <ChevronRight />
                              </button>
                            ) : k === 'role' ? (
                              labels[v]
                            ) : v == null ? (
                              '—'
                            ) : /^\d{4}-\d\d-\d\dT/.test(String(v)) ? (
                              new Date(v).toLocaleString()
                            ) : (
                              String(v)
                            )}
                          </td>
                        )
                      })}
                      {view === 'accounts' && (
                        <td
                          className="accountActions"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="row">
                            {(r.status === 'blocked'
                              ? ['restore']
                              : r.status === 'pending'
                                ? ['approve', 'block']
                                : ['signout', 'block']
                            ).map((action) => (
                              <button
                                className="link"
                                key={action}
                                disabled={busy}
                                onClick={() => manage(r.id, action, r.login)}
                              >
                                {action}
                              </button>
                            ))}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="empty">
              {data ? 'No matching records' : err ? '' : 'Loading records…'}
            </p>
          )}
          <div className="between">
            <button
              className="link"
              disabled={!page}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </button>
            <small>Page {page + 1}</small>
            <button
              className="link"
              disabled={!data?.more}
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
export default function Gate() {
  const [account, set] = useState<User | null | undefined>(),
    [failed, error] = useState(false)
  useEffect(() => {
    try {
      document.documentElement.classList.toggle(
        'dark',
        localStorage.getItem('hema-dark') === 'yes',
      )
    } catch {}
    post({ action: 'me' })
      .then((v) => set(v.account))
      .catch(() => error(true))
    const changed = (e: StorageEvent) => {
      if (e.key === 'hn-session-event') location.reload()
    }
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) location.reload()
    }
    window.addEventListener('storage', changed)
    window.addEventListener('pageshow', restore)
    return () => {
      window.removeEventListener('storage', changed)
      window.removeEventListener('pageshow', restore)
    }
  }, [])
  useEffect(() => {
    if (!account) return
    const check = () => {
      if (document.hidden) return
      post({ action: 'me' })
        .then((d) => {
          if (d.account?.id !== account.id) location.reload()
        })
        .catch(() => {})
    }
    const interval = setInterval(check, 300000)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', check)
    }
  }, [account])
  if (failed)
    return (
      <div className="loading">
        Could not reach the server.{' '}
        <button className="link" onClick={() => location.reload()}>
          Retry
        </button>
      </div>
    )
  if (account === undefined)
    return (
      <div className="loading">
        <img width="36" src="/favicon.svg" alt="" /> Opening Hema Nexus…
      </div>
    )
  return account ? (
    account.role === 3 ? (
      <Admin />
    ) : (
      <App user={account} />
    )
  ) : (
    <Login enter={set} />
  )
}
