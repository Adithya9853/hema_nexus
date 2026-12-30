import {
  randomBytes,
  scrypt,
  timingSafeEqual,
  createCipheriv,
  createDecipheriv,
} from 'node:crypto'
import { TOTP, Secret } from 'otpauth'
import { hash, type Queryable } from './database.ts'

export const fresh = (size = 16) => randomBytes(size).toString('hex')
export const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
}
export const fail = (error: string, status = 400) =>
  Response.json({ error }, { status, headers })
export const answer = (data: unknown, cookie?: string) =>
  Response.json(data, {
    headers: cookie ? { ...headers, 'Set-Cookie': cookie } : headers,
  })
export type Account = {
  account_id: string
  display_name: string
  login: string
  role: number
  status: string
  patient_id: string | null
}
export function who(a: Account) {
  return {
    id: a.account_id,
    name: a.display_name,
    role: a.role,
    username: a.login,
  }
}
export function audit(
  sql: Queryable,
  actor: string,
  event: string,
  subject?: string,
) {
  return sql.query(
    'INSERT INTO hn_audit(actor,event,subject) VALUES($1,$2,$3)',
    [actor, event, subject ?? null],
  )
}
export function sessionCookie(req: Request) {
  const secure = req.url.startsWith('https:')
  const name = secure ? '__Host-hn_session' : 'hn_local'
  const token = req.headers
    .get('cookie')
    ?.split(/; */)
    .find((s) => s.startsWith(name + '='))
    ?.slice(name.length + 1)
  return {
    digest: token && /^[a-f0-9]{64}$/.test(token) ? hash(token) : '',
    set: (t: string) =>
      name +
      '=' +
      t +
      '; HttpOnly; Path=/; SameSite=Lax; Max-Age=' +
      (t ? 28800 : 0) +
      (secure ? '; Secure' : ''),
  }
}
export async function session(
  sql: Queryable,
  req: Request,
  touch = true,
): Promise<Account | undefined> {
  const d = sessionCookie(req).digest
  if (!d) return
  const row = (
    await sql.query(
      !touch
        ? `SELECT a.account_id,a.display_name,a.login,a.role,a.status,a.patient_id FROM hn_accounts a JOIN hn_sessions s USING(account_id)
        WHERE s.digest=$1 AND a.status='active' AND s.expires_at>now() AND s.seen_at>now()-interval '30 minutes'`
        : `UPDATE hn_sessions s SET seen_at=now() FROM hn_accounts a
 WHERE s.digest=$1 AND a.account_id=s.account_id AND a.status='active'
 AND s.expires_at>now() AND s.seen_at>now()-interval '30 minutes'
 RETURNING a.account_id,a.display_name,a.login,a.role,a.status,a.patient_id`,
      [d],
    )
  ).rows[0]
  return row as Account | undefined
}
export async function throttle(
  sql: Queryable,
  label: string,
  max: number,
  seconds = 900,
) {
  const row = (
    await sql.query(
      `INSERT INTO hn_limits(bucket,attempts,until_at) VALUES($1,1,now()+$2::int*interval '1 second')
 ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN hn_limits.until_at<=now() THEN 1 ELSE hn_limits.attempts+1 END,
 until_at=CASE WHEN hn_limits.until_at<=now() THEN excluded.until_at ELSE hn_limits.until_at END RETURNING attempts`,
      [hash(label), seconds],
    )
  ).rows[0]
  return row.attempts <= max
}
async function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password,
      salt,
      64,
      { N: 32768, r: 8, p: 3, maxmem: 80 * 1024 * 1024 },
      (err, k) => (err ? reject(err) : resolve(k)),
    ),
  )
}
function equal(a: string, b: string) {
  return (
    a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
  )
}
function wrap(secret: string, key: Buffer) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key.subarray(32), iv)
  return Buffer.concat([
    iv,
    cipher.update(secret, 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString('base64')
}
function unwrap(raw: string, key: Buffer) {
  const data = Buffer.from(raw, 'base64')
  const cipher = createDecipheriv(
    'aes-256-gcm',
    key.subarray(32),
    data.subarray(0, 12),
  )
  cipher.setAuthTag(data.subarray(-16))
  return Buffer.concat([
    cipher.update(data.subarray(12, -16)),
    cipher.final(),
  ]).toString()
}
function otp(secret: string, code: unknown) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null
  const now = Date.now(),
    delta = new TOTP({ secret: Secret.fromBase32(secret) }).validate({
      token: code,
      window: 1,
      timestamp: now,
    })
  return delta == null ? null : Math.floor(now / 30000) + delta
}
const invalid = () =>
  fail('Check your role, username, passphrase and authenticator code.', 401)
export function validName(s: unknown): s is string {
  return (
    typeof s === 'string' &&
    s.trim().length >= 2 &&
    s.length <= 41 &&
    !/[\x00-\x1f\x7f]/.test(s)
  )
}
export async function auth(
  sql: Queryable,
  req: Request,
  b: any,
  ip: string,
  ownerId: string,
) {
  const cookie = sessionCookie(req)
  if (b.action === 'logout') {
    await sql.query('DELETE FROM hn_sessions WHERE digest=$1', [cookie.digest])
    return answer({ done: true }, cookie.set(''))
  }
  if (b.action === 'me') {
    const a = await session(sql, req, false)
    return answer({
      account: a && (a.role !== 3 || a.account_id === ownerId) ? who(a) : null,
    })
  }
  const login =
    typeof b.username === 'string' ? b.username.toLowerCase().trim() : ''
  const role = b.role,
    password = b.password
  if (
    !/^[a-z0-9][a-z0-9._-]{3,39}$/.test(login) ||
    ![0, 1, 2, 3].includes(role)
  )
    return fail(
      'Use 4–40 letters, digits, dots, underscores or hyphens for your username.',
    )
  if (
    !['signup', 'signin', 'recover'].includes(b.action) ||
    typeof password !== 'string' ||
    password.length > 128
  )
    return invalid()
  if (
    !(await throttle(sql, 'auth-ip:' + ip, 60)) ||
    !(await throttle(sql, 'account:' + login, 12))
  )
    return fail('Too many attempts. Try again in 15 minutes.', 429)
  if (b.action !== 'signin') {
    if (
      password.trim().length < 15 ||
      password.toLowerCase().includes(login) ||
      new Set(password).size < 6 ||
      /^(password|12345678|qwerty|letmein|hema nexus)/i.test(password)
    )
      return fail(
        'Use 15–128 characters. Try several unrelated words without your username.',
      )
    const name = typeof b.name === 'string' ? b.name.trim() : ''
    if (b.action === 'signup' && !validName(name))
      return fail('Enter a display name of 2–41 characters.')
    const factor = b.factor ?? ''
    if (typeof factor !== 'string') return fail('Invalid authenticator setup.')
    if (
      (role !== 0 || factor) &&
      (!/^[A-Z2-7]{32}$/.test(factor) || otp(factor, b.otp) == null)
    )
      return fail('Verify the six-digit code from your authenticator app.')
    const recovery = fresh(20),
      salt = fresh(),
      key = await derive(password, salt)
    const params = [
      salt,
      key.subarray(0, 32).toString('hex'),
      factor ? wrap(factor, key) : null,
      hash(recovery),
    ]
    let uid = fresh()
    if (b.action === 'signup') {
      if (!(await throttle(sql, 'signup:' + ip, 12, 3600)))
        return fail('Please try again in an hour.', 429)
      const row = await sql.query(
        `INSERT INTO hn_accounts(salt,verifier,factor,recovery_hash,account_id,login,display_name,role,status,patient_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING RETURNING account_id`,
        [
          ...params,
          uid,
          login,
          name,
          role,
          role === 0 ? 'active' : 'pending',
          role === 0 ? 'HN-' + fresh(8).toUpperCase() : null,
        ],
      )
      if (!row.rows.length)
        return fail(
          'Choose another username or sign in to your existing account.',
          409,
        )
    } else {
      if (typeof b.recovery !== 'string' || !/^[a-f0-9]{40}$/.test(b.recovery))
        return fail('Invalid recovery key.', 401)
      const row = await sql.query(
        `UPDATE hn_accounts SET salt=$1,verifier=$2,factor=$3,recovery_hash=$4,last_step=NULL
    WHERE login=$5 AND role=$6 AND recovery_hash=$7 AND status<>'blocked' RETURNING account_id`,
        [...params, login, role, hash(b.recovery)],
      )
      if (!row.rows.length) return fail('Invalid recovery details.', 401)
      uid = row.rows[0].account_id
      await sql.query('DELETE FROM hn_sessions WHERE account_id=$1', [uid])
    }
    await audit(
      sql,
      uid,
      b.action === 'signup' ? 'Account created' : 'Credentials recovered',
    )
    return answer({ id: uid, recovery })
  }
  const account = (
    await sql.query(
      'SELECT * FROM hn_accounts WHERE login=$1 AND role=$2 FOR UPDATE',
      [login, role],
    )
  ).rows[0]
  const key = await derive(password, account?.salt ?? fresh())
  if (!account || !equal(account.verifier, key.subarray(0, 32).toString('hex')))
    return invalid()
  if (account.factor) {
    const step = otp(unwrap(account.factor, key), b.otp)
    if (step == null) return invalid()
    if (account.last_step != null && step <= +account.last_step)
      return fail('This code was already used. Wait for the next code.', 401)
    await sql.query('UPDATE hn_accounts SET last_step=$2 WHERE account_id=$1', [
      account.account_id,
      step,
    ])
  }
  // An owner must explicitly pin a random enrollment ID through a trusted channel.
  if (
    role === 3 &&
    account.status === 'pending' &&
    ownerId === account.account_id
  ) {
    await sql.query(
      "UPDATE hn_accounts SET status='active' WHERE account_id=$1",
      [ownerId],
    )
    account.status = 'active'
    await audit(sql, ownerId, 'Owner activated')
  }
  if (account.status === 'pending')
    return answer({ pending: true, id: account.account_id })
  if (
    account.status !== 'active' ||
    (role === 3 && account.account_id !== ownerId)
  )
    return fail('Account unavailable. Contact the project owner.', 403)
  const token = fresh(32)
  await sql.query(
    `DELETE FROM hn_sessions WHERE digest=$1 OR expires_at<now() OR seen_at<now()-interval '30 minutes'`,
    [cookie.digest],
  )
  await sql.query(
    "INSERT INTO hn_sessions(digest,account_id,expires_at) VALUES($1,$2,now()+interval '8 hours')",
    [hash(token), account.account_id],
  )
  await sql.query('DELETE FROM hn_limits WHERE bucket=$1 OR until_at<now()', [
    hash('account:' + login),
  ])
  await audit(sql, account.account_id, 'Signed in')
  return answer({ account: who(account as Account) }, cookie.set(token))
}
