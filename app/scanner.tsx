'use client'
import { useRef, useState, useEffect } from 'react'
import { Camera, ImageUp, ScanLine } from 'lucide-react'
export default function Scanner({
  scan,
  busy,
}: {
  scan: (t: string) => void
  busy: boolean
}) {
  const video = useRef<HTMLVideoElement>(null),
    [err, error] = useState(''),
    [on, active] = useState(false),
    [token, code] = useState('')
  const file = useRef<HTMLInputElement>(null)
  async function decode(el: CanvasImageSource, w: number, h: number) {
    const { default: jsQR } = await import('jsqr')
    const canvas = document.createElement('canvas'),
      f = Math.min(1, 1300 / Math.max(w, h))
    canvas.width = w * f
    canvas.height = h * f
    const c = canvas.getContext('2d')!
    c.drawImage(el, 0, 0, canvas.width, canvas.height)
    return jsQR(
      c.getImageData(0, 0, canvas.width, canvas.height).data,
      canvas.width,
      canvas.height,
    )?.data
  }
  useEffect(() => {
    if (!on) return
    let stop = false,
      stream: MediaStream | undefined,
      t: number
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
        })
        if (stop) {
          stream.getTracks().forEach((x) => x.stop())
          return
        }
        const v = video.current!
        v.srcObject = stream
        await v.play()
        async function tick() {
          if (stop) return
          const r = v.videoWidth
            ? await decode(v, v.videoWidth, v.videoHeight)
            : null
          if (stop) return
          if (r) {
            active(false)
            scan(r)
            return
          }
          t = window.setTimeout(tick, 300)
        }
        await tick()
      } catch {
        error(
          'Camera unavailable. Allow camera access, upload a QR image or paste the token.',
        )
        active(false)
      }
    }
    start()
    return () => {
      stop = true
      clearTimeout(t)
      stream?.getTracks().forEach((x) => x.stop())
    }
  }, [on])
  return (
    <div className="stack">
      <div className="viewfinder">
        {on ? <video ref={video} playsInline muted /> : <ScanLine size={82} />}
      </div>
      <div className="row">
        <button
          className="primary"
          disabled={busy}
          onClick={() => {
            error('')
            active(!on)
          }}
        >
          <Camera />
          {on ? 'Stop camera' : 'Open camera'}
        </button>
        <button
          className="soft"
          disabled={busy}
          onClick={() => {
            active(false)
            file.current?.click()
          }}
        >
          <ImageUp />
          QR image
        </button>
      </div>
      <input
        ref={file}
        hidden
        type="file"
        accept="image/*"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          if (!f) return
          e.target.value = ''
          error('')
          try {
            const img = await createImageBitmap(f)
            const r = await decode(img, img.width, img.height)
            img.close()
            if (!r) throw Error()
            scan(r)
          } catch {
            error('No readable QR found. Choose a clearer image.')
          }
        }}
      />
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          active(false)
          scan(token.trim())
        }}
      >
        <input
          aria-label="QR token"
          placeholder="Paste QR token"
          value={token}
          onChange={(e) => code(e.target.value)}
        />
        <button className="soft" disabled={busy || !token.trim()}>
          Check
        </button>
      </form>
      {err && <p role="alert">{err}</p>}
    </div>
  )
}
