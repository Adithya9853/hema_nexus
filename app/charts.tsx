'use client'
import { useState, useId } from 'react'
import {
  HeartPulse,
  Activity,
  Droplet,
  Droplets,
  FlaskConical,
  Thermometer,
  ChevronRight,
  ChevronDown,
  Wind,
  Heart,
} from 'lucide-react'
import { Data, day, names, units } from './model'
export const colors = [
  '#fa4663',
  '#8262f6',
  '#2383fa',
  '#09af98',
  '#e04e77',
  '#4777ea',
  '#ef9236',
  '#9060dd',
  '#19a495',
  '#ef8339',
  '#576eec',
  '#008ca4',
]
export const icons = [
  Heart,
  Activity,
  Wind,
  Droplet,
  Droplets,
  HeartPulse,
  FlaskConical,
  Droplet,
  FlaskConical,
  Thermometer,
  Droplets,
  FlaskConical,
]
export const date = (at: number) =>
  new Date(at).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
export const clock = (at: number) =>
  new Date(at).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  })
export const swatch = (i: number) =>
  ({ '--accent': colors[i] }) as React.CSSProperties
export function Icon({ i }: { i: number }) {
  const I = icons[i]
  return (
    <span className="tile" style={swatch(i)}>
      <I size={21} fill={i === 0 || i === 3 ? 'currentColor' : 'none'} />
    </span>
  )
}
const series = [
  [68, 70, 69, 73, 67, 65, 70, 71, 69, 74, 76, 72, 69, 71, 73, 70, 72],
  [
    118, 116, 119, 117, 114, 118, 117, 122, 119, 118, 121, 118, 117, 112, 116,
    120, 118,
  ],
  [96, 97, 96, 96, 98, 97, 97, 99, 98, 98, 96, 97, 98, 97, 98, 99, 98],
  [92, 94, 92, 96, 98, 94, 93, 98, 96, 97, 103, 99, 95, 94, 98, 94, 96],
]
export function history(d: Data, i: number) {
  let points: { at: number; v: string }[] = []
  if (i < 4) {
    for (let k = 89; k >= 0; k--) {
      const s = series[i],
        v = k < s.length ? s[s.length - 1 - k] : s[(k * 7 + 2) % s.length]
      points.push({
        at: d.anchor - k * day - 7200000,
        v: i === 1 ? v + '/' + (76 + (v - 118)) : String(v),
      })
    }
  }
  d.reports
    .filter((r) => r.values[i] != null)
    .forEach((r) => points.push({ at: r.at, v: r.values[i] }))
  return points.sort((a, b) => a.at - b.at)
}
function path(p: number[][]) {
  return p
    .map(([x, y], i) => {
      if (!i) return 'M' + x + ' ' + y
      const [a, b] = p[i - 1],
        h = (x - a) * 0.47
      return (
        'C' + (a + h) + ' ' + b + ' ' + (x - h) + ' ' + y + ' ' + x + ' ' + y
      )
    })
    .join(' ')
}
export function Snapshot({
  d,
  i,
  open,
}: {
  d: Data
  i: number
  open: () => void
}) {
  const id = useId().replaceAll(':', ''),
    a = history(d, i),
    v = a.at(-1)?.v
  const vals = a.slice(-17).map((x) => parseFloat(x.v)),
    hi = Math.max(...vals),
    lo = Math.min(...vals)
  const line = path(
    vals.map((n, k) => [
      (k * 300) / (vals.length - 1 || 1),
      46 - ((n - lo) / (hi - lo || 1)) * 37,
    ]),
  )
  return (
    <button className="panel metric" onClick={open} style={swatch(i)}>
      <div className="row">
        <Icon i={i} />
        <b>{names[i]}</b>
        <ChevronRight className="push muted" size={17} />
      </div>
      <div className="value">
        {v ?? '—'} <small>{units[i]}</small>
      </div>
      {vals.length > 1 ? (
        <svg
          viewBox="0 0 300 66"
          className="spark"
          preserveAspectRatio="none"
          aria-hidden
        >
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop stopColor={colors[i]} stopOpacity=".21" />
              <stop offset="1" stopColor={colors[i]} stopOpacity=".015" />
            </linearGradient>
          </defs>
          <path d={line + ' L300 66 H0 Z'} fill={'url(#' + id + ')'} />
          <path
            d={line}
            fill="none"
            stroke={colors[i]}
            strokeWidth="2.3"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      ) : (
        <small>{v ? date(a.at(-1)!.at) : 'No readings'}</small>
      )}
    </button>
  )
}
export function Trends({
  d,
  i,
  setI,
}: {
  d: Data
  i: number
  setI: (n: number) => void
}) {
  const [period, setPeriod] = useState(7),
    [hover, setHover] = useState(-1)
  const all = history(d, i),
    now = Date.now(),
    a = all.filter((x) => x.at >= now - period * day)
  const nums = a.map((x) => parseFloat(x.v)),
    bp = i === 1 ? a.map((x) => +x.v.split('/')[1]) : []
  const raw = [...nums, ...bp],
    low = Math.min(...raw),
    high = Math.max(...raw)
  const step = Math.max(
    Math.ceil((high - low) / 3),
    i === 0 ? 5 : i === 1 ? 15 : i === 2 ? 1 : i === 3 ? 5 : 1,
  )
  const min = Math.max(0, Math.floor((high + low) / 2) - step * 2)
  const top = min + 4 * step
  const xy = (n: number, k: number) => [
    nums.length === 1 ? 50 : (k * 100) / (nums.length - 1),
    ((top - n) / (4 * step)) * 100,
  ]
  const points = nums.map(xy),
    line = path(points)
  const h = hover >= 0 && hover < a.length ? hover : a.length - 1
  return (
    <section className="panel trends">
      <div className="between">
        <h2>Health trends</h2>
        <div className="segment">
          {[7, 30, 90].map((n) => (
            <button
              key={n}
              className={period === n ? 'on' : ''}
              onClick={() => {
                setPeriod(n)
                setHover(-1)
              }}
            >
              {n}D
            </button>
          ))}
        </div>
      </div>
      <div className="row chartlabel">
        <div className="select">
          <select
            aria-label="Trend measurement"
            value={i}
            onChange={(e) => {
              setI(+e.target.value)
              setHover(-1)
            }}
          >
            {names.map((s, k) => (
              <option key={s} value={k}>
                {s}
              </option>
            ))}
          </select>
          <ChevronDown size={16} />
        </div>
        <small>{units[i]}</small>
        {i === 1 && <small>Blue systolic · Purple diastolic</small>}
      </div>
      {a.length === 0 ? (
        <p className="empty">No readings in this period.</p>
      ) : (
        <div
          className="graph"
          onMouseLeave={() => setHover(-1)}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            setHover(
              Math.max(
                0,
                Math.min(
                  a.length - 1,
                  Math.round(((e.clientX - r.left) / r.width) * (a.length - 1)),
                ),
              ),
            )
          }}
        >
          {[0, 1, 2, 3, 4].map((k) => (
            <div className="gridline" key={k} style={{ top: k * 25 + '%' }}>
              <small>{top - k * step}</small>
            </div>
          ))}
          <svg
            width="100%"
            height="100%"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
          >
            <defs>
              <linearGradient id="fill" x1="0" x2="0" y1="0" y2="1">
                <stop stopColor="#317fff" stopOpacity=".24" />
                <stop offset="1" stopColor="#317fff" stopOpacity="0" />
              </linearGradient>
            </defs>
            {a.length > 1 && <path d={line + ' V100 H0Z'} fill="url(#fill)" />}
            <path
              d={line}
              stroke="#2876fa"
              fill="none"
              strokeWidth="2.8"
              vectorEffect="non-scaling-stroke"
            />
            {bp.length > 0 && (
              <path
                d={path(bp.map(xy))}
                stroke="#8764e7"
                fill="none"
                strokeWidth="2.4"
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>
          {points.map(
            ([x, y], k) =>
              (points.length <= 10 || k === h) && (
                <button
                  key={k}
                  className={'point ' + (k === h ? 'active' : '')}
                  aria-label={date(a[k].at) + ' ' + a[k].v + ' ' + units[i]}
                  style={{ left: x + '%', top: y + '%' }}
                  onFocus={() => setHover(k)}
                  onClick={() => setHover(k)}
                />
              ),
          )}
          {hover >= 0 && (
            <span
              className="tip"
              style={{
                left: Math.min(84, Math.max(16, points[h][0])) + '%',
                top: points[h][1] + '%',
              }}
            >
              {a[h].v} {units[i]} · {date(a[h].at).slice(0, -5)}
            </span>
          )}
          <div className="axis">
            {Array.from(
              { length: Math.min(a.length, period === 7 ? 7 : 5) },
              (_, k) => {
                const index = Math.round(
                  (k * (a.length - 1)) /
                    (Math.min(a.length, period === 7 ? 7 : 5) - 1 || 1),
                )
                return (
                  <small key={k}>
                    {new Date(a[index].at).toLocaleDateString(
                      'en-GB',
                      period === 7
                        ? { weekday: 'short' }
                        : { month: 'short', day: 'numeric' },
                    )}
                  </small>
                )
              },
            )}
          </div>
        </div>
      )}
    </section>
  )
}
