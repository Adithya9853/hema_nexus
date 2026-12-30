import { useState, useEffect, useRef } from 'react'
import { Download, LoaderCircle } from 'lucide-react'
import type { Report } from './model'
export const date = (value: number | string, time = true) =>
  new Date(value).toLocaleString('en-GB', {
    dateStyle: 'medium',
    timeStyle: time ? 'short' : undefined,
  })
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

export function useAdminRecord<T extends { reports: Report[] }>(
  scope: 'patient' | 'facility',
  id: string,
) {
  const key = scope + 'Id'
  const dialog = useRef<HTMLDialogElement>(null)
  const [info, update] = useState<T>()
  const [error, say] = useState('')
  const [version, reload] = useState(0)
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
    request({ action: scope, [key]: id }, controller.signal)
      .then((res) => res.json())
      .then((value) => {
        if (!controller.signal.aborted) update(value)
      })
      .catch((err) => {
        if (!controller.signal.aborted) say(err.message)
      })
    return () => controller.abort()
  }, [scope, key, id, version])
  async function download(reportId: string) {
    if (pending.current) return
    const task = new AbortController()
    pending.current = task
    showError('')
    setDownload(reportId)
    try {
      const res = await request(
        {
          action: scope + '-pdf',
          [key]: id,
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
      a.download =
        'Hema-Nexus-' +
        (scope === 'patient' ? id : 'facility') +
        '-' +
        reportId +
        '.pdf'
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
  return { dialog, info, error, reload, downloading, downloadError, pdf }
}
