import { useRef, useState } from 'react'
import { saveIdPhotos } from '../api'
import { getUser, setUser } from '../storage'
import { Button, Sheet, Spinner } from './ui'

// A BE's ID card, front and back. Photos are shrunk on the phone (longest side
// 1400 px, JPEG) before upload, so they go through on a weak connection. The
// server keeps them in a private Drive folder; only admins can open them.

const MAX_SIDE = 1400
const QUALITY = 0.72

function shrink(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
      const w = Math.round(img.naturalWidth * scale)
      const h = Math.round(img.naturalHeight * scale)
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      canvas.getContext('2d').drawImage(img, 0, 0, w, h)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL('image/jpeg', QUALITY))
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('That file is not a photo the phone can read. Try again with the camera.'))
    }
    img.src = url
  })
}

function Slot({ label, value, onPick, busy }) {
  const input = useRef(null)
  return (
    <div>
      <p className="text-sm font-semibold text-ink/70 mb-2">{label}</p>
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy}
        className={`pick relative w-full aspect-[1.586] rounded-2xl border-2 overflow-hidden flex items-center justify-center ${value ? 'border-gold' : 'border-dashed border-ink/20 bg-mist'}`}
        aria-label={value ? `Retake ${label}` : `Take ${label}`}
      >
        {value ? (
          <>
            <img src={value} alt={label} className="absolute inset-0 w-full h-full object-cover" />
            <span className="absolute bottom-2 right-2 rounded-full bg-ink/80 text-paper text-xs font-semibold px-3 py-1.5">Retake</span>
          </>
        ) : (
          <span className="flex flex-col items-center gap-2 text-ink/55">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
              <circle cx="12" cy="13" r="3.5" />
            </svg>
            <span className="text-sm font-semibold">Take photo</span>
          </span>
        )}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) onPick(f)
        }}
      />
    </div>
  )
}

export default function IdPhotos({ onClose, onDone, required = false }) {
  const [front, setFront] = useState('')
  const [back, setBack] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  async function pick(side, file) {
    setError('')
    setBusy('Preparing photo…')
    try {
      const data = await shrink(file)
      side === 'front' ? setFront(data) : setBack(data)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  async function save() {
    setError('')
    setBusy('Uploading…')
    try {
      await saveIdPhotos(front, back)
      const u = getUser()
      if (u) setUser({ ...u, hasId: true })
      onDone?.()
    } catch (err) {
      setError(navigator.onLine ? err.message : 'No connection. The ID photos need signal to upload.')
    } finally {
      setBusy('')
    }
  }

  return (
    <Sheet
      title="Your ID card"
      onClose={onClose}
      footer={
        <Button variant="gold" onClick={save} disabled={!front || !back || !!busy}>
          {busy ? (
            <span className="inline-flex items-center gap-2">
              <Spinner /> {busy}
            </span>
          ) : (
            'Save ID photos'
          )}
        </Button>
      }
    >
      <p className="text-sm text-ink/70">
        {required ? 'Before your first survey, take' : 'Take'} a clear photo of the front and the back of your ID card. Lay it flat, fill the frame and make sure the text is sharp.
      </p>
      <div className="space-y-4 mt-1">
        <Slot label="Front" value={front} onPick={(f) => pick('front', f)} busy={!!busy} />
        <Slot label="Back" value={back} onPick={(f) => pick('back', f)} busy={!!busy} />
      </div>
      {error && <p className="rounded-xl bg-paper border border-ink/15 border-l-4 border-l-gold text-ink text-sm px-4 py-3 mt-2">{error}</p>}
      <p className="text-xs text-ink/50">Only admins can see these photos.</p>
    </Sheet>
  )
}
