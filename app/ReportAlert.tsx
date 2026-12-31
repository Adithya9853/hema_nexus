import { useEffect, useRef, useState, type RefObject } from 'react'
import { BellRing, X } from 'lucide-react'
import type { Data, Report } from './model'
import './reportAlert.css'

type Update = Data & { serverTime?: number }

// The normal request path owns the UI. Background reads never take the busy
// state, interrupt an edit, or supersede a request started by the patient.
export function usePatientUpdates(
  account: string,
  enabled: boolean,
  revision: number,
  serial: RefObject<number>,
  receive: (d: Update) => void,
) {
  const accept = useRef(receive)
  useEffect(() => {
    accept.current = receive
  }, [receive])
  useEffect(() => {
    if (!enabled) return
    const generation = serial.current
    let timer: number | undefined
    let flight: AbortController | undefined
    let disposed = false,
      delay = 2000
    function stop() {
      clearTimeout(timer)
      flight?.abort()
      flight = undefined
    }
    function schedule() {
      if (!disposed && !document.hidden && navigator.onLine)
        timer = window.setTimeout(check, delay)
    }
    async function check() {
      if (disposed || document.hidden || !navigator.onLine || flight) return
      const controller = new AbortController()
      flight = controller
      const timeout = window.setTimeout(() => controller.abort(), 12000)
      try {
        const response = await fetch('/api/workspace?revision=' + revision, {
          cache: 'no-store',
          headers: { 'X-HN-Account': account },
          signal: controller.signal,
        })
        if (controller.signal.aborted || serial.current !== generation) return
        if (response.status === 401 || response.status === 403) {
          location.reload()
          return
        }
        if (!response.ok) throw Error()
        if (response.status !== 204) {
          const next: Update = await response.json()
          if (
            !controller.signal.aborted &&
            serial.current === generation &&
            next.revision > revision
          )
            accept.current(next)
        }
        delay = 2000
      } catch {
        if (flight === controller) delay = Math.min(delay * 2, 30000)
      } finally {
        clearTimeout(timeout)
        if (flight === controller) {
          flight = undefined
          schedule()
        }
      }
    }
    function resume() {
      stop()
      delay = 2000
      void check()
    }
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    window.addEventListener('offline', stop)
    schedule()
    return () => {
      disposed = true
      stop()
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
      window.removeEventListener('offline', stop)
    }
  }, [account, enabled, revision, serial])
}

export function useArrivals(reports?: Report[]) {
  const known = useRef<Set<string> | null>(null)
  const [pending, setPending] = useState<Report[]>([])
  useEffect(() => {
    if (!reports) return
    const previous = known.current
    known.current = new Set(reports.map((r) => r.id))
    // Establish the first load as a baseline. Compare IDs, not device time.
    if (!previous) return
    const incoming = reports.filter(
      (r) => (r.org === 1 || r.org === 2) && r.patientId && !previous.has(r.id),
    )
    if (incoming.length) setPending((old) => [...incoming, ...old])
  }, [reports])
  function dismiss(id: string) {
    setPending((old) => (old.length ? old.filter((r) => r.id !== id) : old))
  }
  return { pending, dismiss }
}

export function ReportAlert({
  count,
  disabled,
  onOpen,
  onDismiss,
}: {
  count: number
  disabled: boolean
  onOpen: () => void
  onDismiss: () => void
}) {
  const [compact, shrink] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => shrink(true), 8000)
    return () => clearTimeout(timer)
  }, [])
  const title = count === 1 ? 'New report ready' : count + ' new reports ready'
  return (
    <aside
      className={'reportArrival' + (compact ? ' folded' : '')}
      aria-label="Report notification"
      aria-live="polite"
      aria-atomic="true"
    >
      <button
        type="button"
        disabled={disabled}
        onClick={onOpen}
        className="arrivalOpen"
        aria-label={title + '. Open latest report'}
        title="Open latest report"
      >
        <span className="arrivalBell">
          <BellRing size={23} aria-hidden="true" />
          <b>{count > 9 ? '9+' : count}</b>
        </span>
        <span className="arrivalCopy">
          <strong>{title}</strong>
          <span>View report →</span>
        </span>
      </button>
      <button
        type="button"
        className="arrivalClose"
        onClick={onDismiss}
        aria-label="Dismiss report notification"
      >
        <X size={16} />
      </button>
    </aside>
  )
}
