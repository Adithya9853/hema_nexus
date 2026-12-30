'use client'
import { useState, useRef, useEffect } from 'react'
import { Camera, ImagePlus, Check, RotateCcw, Trash2 } from 'lucide-react'

export function usePortrait(photo: string | null) {
  const [url, setURL] = useState(photo || '/favicon.svg')
  useEffect(() => setURL(photo || '/favicon.svg'), [photo])
  async function save(image: Blob | null) {
    let src: string | null = null
    if (image)
      src = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(image)
      })
    const res = await fetch('/api/photo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ photo: src }),
    })
    if (res.status === 401) location.reload()
    if (!res.ok) throw Error()
    setURL((await res.json()).photo || '/favicon.svg')
  }
  return {
    url,
    save,
    custom: url !== '/favicon.svg',
    loading: false,
    failed: false,
  }
}

export function PhotoEditor({
  portrait,
}: {
  portrait: ReturnType<typeof usePortrait>
}) {
  const file = useRef<HTMLInputElement>(null),
    capture = useRef<HTMLInputElement>(null),
    video = useRef<HTMLVideoElement>(null)
  const [camera, setCamera] = useState(false),
    [live, setLive] = useState(false),
    [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<Blob | null>(null),
    [preview, setPreview] = useState(''),
    [message, say] = useState(''),
    [remove, ask] = useState(false)
  useEffect(() => {
    if (!pending) {
      setPreview('')
      return
    }
    const src = URL.createObjectURL(pending)
    setPreview(src)
    return () => URL.revokeObjectURL(src)
  }, [pending])
  useEffect(() => {
    if (!camera) return
    let stop = false,
      stream: MediaStream | undefined
    const end = () => stream?.getTracks().forEach((t) => t.stop())
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: 'user' },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
        })
        if (stop) {
          end()
          return
        }
        const v = video.current!
        v.srcObject = stream
        await v.play()
        if (!stop) setLive(true)
      } catch {
        if (!stop) {
          say(
            'Camera unavailable. Allow camera access in your browser, try your device camera or upload a photo.',
          )
          setCamera(false)
        }
      }
    }
    start()
    return () => {
      stop = true
      end()
    }
  }, [camera])
  function prepare(input: CanvasImageSource, width: number, height: number) {
    const size = Math.min(width, height)
    if (!size) throw Error()
    const canvas = document.createElement('canvas')
    canvas.width = 448
    canvas.height = 448
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#e4f0ff'
    ctx.fillRect(0, 0, 448, 448)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(
      input,
      (width - size) / 2,
      (height - size) / 2,
      size,
      size,
      0,
      0,
      448,
      448,
    )
    canvas.toBlob(
      (blob) => {
        if (blob) {
          setPending(blob)
          say('')
        } else say('Unable to prepare this photo. Choose a different image.')
      },
      'image/jpeg',
      0.91,
    )
  }
  async function choose(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    if (f.size > 20 * 1024 * 1024) {
      say('Choose an image smaller than 20 MB.')
      return
    }
    const src = URL.createObjectURL(f)
    try {
      const img = new Image()
      img.src = src
      await img.decode()
      prepare(img, img.naturalWidth, img.naturalHeight)
    } catch {
      say('Cannot read this format. Try a JPEG, PNG or WebP image.')
    } finally {
      URL.revokeObjectURL(src)
    }
  }
  async function save(blob: Blob | null) {
    setBusy(true)
    say('')
    try {
      await portrait.save(blob)
      setPending(null)
      ask(false)
      say(blob ? 'Profile photo saved.' : 'Profile photo removed.')
    } catch {
      say('Could not save the change. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  function take() {
    say('')
    setLive(false)
    if (
      !navigator.mediaDevices?.getUserMedia ||
      (matchMedia('(pointer: coarse)').matches &&
        'capture' in document.createElement('input'))
    )
      capture.current?.click()
    else setCamera(true)
  }
  return (
    <section className="photoEditor">
      <input type="file" hidden ref={file} accept="image/*" onChange={choose} />
      <input
        type="file"
        hidden
        ref={capture}
        accept="image/*"
        capture="user"
        onChange={choose}
      />
      {camera ? (
        <>
          <video
            ref={video}
            autoPlay
            muted
            playsInline
            aria-label="Front camera preview"
          />
          <div className="row">
            <button
              className="primary"
              disabled={!live}
              onClick={() => {
                const v = video.current!
                try {
                  prepare(v, v.videoWidth, v.videoHeight)
                  setCamera(false)
                } catch {
                  say('Wait for the camera to start.')
                }
              }}
            >
              <Camera />
              Capture
            </button>
            <button className="soft" onClick={() => setCamera(false)}>
              Cancel
            </button>
          </div>
        </>
      ) : (
        <>
          <img
            className="portrait"
            src={preview || portrait.url}
            alt={pending ? 'New profile photo preview' : 'Profile photo'}
          />
          {pending ? (
            <div className="row">
              <button
                className="primary"
                disabled={busy}
                onClick={() => save(pending)}
              >
                <Check />
                Save photo
              </button>
              <button
                className="soft"
                disabled={busy}
                onClick={() => {
                  setPending(null)
                  say('')
                }}
              >
                <RotateCcw />
                Discard
              </button>
            </div>
          ) : remove ? (
            <>
              <b>Remove your profile photo?</b>
              <div className="row">
                <button
                  className="soft"
                  disabled={busy}
                  onClick={() => save(null)}
                >
                  Remove
                </button>
                <button
                  className="soft"
                  disabled={busy}
                  onClick={() => ask(false)}
                >
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="row">
                <button
                  className="soft"
                  disabled={portrait.loading}
                  onClick={() => {
                    say('')
                    file.current?.click()
                  }}
                >
                  <ImagePlus />
                  Upload photo
                </button>
                <button
                  className="soft"
                  disabled={portrait.loading}
                  onClick={take}
                >
                  <Camera />
                  Take photo
                </button>
              </div>
              {portrait.custom && (
                <button className="link" onClick={() => ask(true)}>
                  <Trash2 />
                  Remove photo
                </button>
              )}
            </>
          )}
        </>
      )}
      {portrait.failed && (
        <small>Couldn’t load your saved photo. Reload to try again.</small>
      )}
      {message && <small role="status">{message}</small>}
      {message.startsWith('Camera unavailable') && (
        <button className="link" onClick={() => capture.current?.click()}>
          Use device camera
        </button>
      )}
    </section>
  )
}
