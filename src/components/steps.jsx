import { useEffect, useRef, useState } from 'react'
import { requestOutlet } from '../api'
import { latestFix } from '../location'
import { findOutlet, localOutlet, normOutletId } from '../outlets'
import { Button, Field, Notice, Sheet, Spinner, inputClass } from './ui'

function Title({ n, children, sub }) {
  return (
    <div className="mb-5 anim-rise">
      <p className="text-xs uppercase tracking-wider text-gold-dark font-semibold">Outlet</p>
      <h2 className="font-serif text-2xl mt-1 leading-tight">{children}</h2>
      {sub && <p className="text-sm text-ink/60 mt-1">{sub}</p>}
    </div>
  )
}

// Outlet step: the BE pastes or types only the outlet ID. Name, division, agent and territory
// are filled from the National Outlet data, and the server fills them again on
// save, so a survey sent offline still gets the right details.
const DETAIL_ROWS = [
  ['division', 'Division'],
  ['agent', 'Agent'],
  ['parentTerritory', 'Parent territory'],
  ['territory', 'Territory'],
]
const CLEAR = { picked: false, offline: false, outletName: '', division: '', agent: '', parentTerritory: '', territory: '' }

export function StepOutlet({ data, set }) {
  const [state, setState] = useState(data.picked ? 'found' : data.offline ? 'offline' : 'idle') // idle | looking | found | notfound | offline
  const [asking, setAsking] = useState(false)
  const seq = useRef(0)

  function fill(id, o) {
    set({ ...CLEAR, picked: true, outletId: id, outletName: o.outletName, division: o.division, agent: o.agent, parentTerritory: o.parentTerritory, territory: o.territory })
    setState('found')
  }

  async function look(raw) {
    const id = normOutletId(raw)
    const n = ++seq.current
    if (id.length < 4) {
      setState('idle')
      return
    }
    setState('looking')
    try {
      const r = await findOutlet(id)
      if (n !== seq.current) return
      if (r.found) {
        fill(id, r.outlet)
      } else {
        setState('notfound')
      }
    } catch {
      if (n !== seq.current) return
      set({ offline: true })
      setState('offline')
    }
  }

  // Looks the ID up once the BE stops typing
  useEffect(() => {
    if (data.picked) return
    const t = setTimeout(() => look(data.outletId), 450)
    return () => clearTimeout(t)
  }, [data.outletId])

  // Outlets stored on the phone fill in on the keystroke, with no waiting
  function type(e) {
    seq.current++
    const id = e.target.value.replace(/\s+/g, '').toUpperCase()
    const o = id.length >= 4 ? localOutlet(id) : null
    if (o) return fill(id, o)
    set({ ...CLEAR, outletId: id })
    setState('idle')
  }

  if (data.picked) {
    return (
      <>
        <Title n={1}>Outlet</Title>
        <div className="anim-pop rounded-2xl bg-ink text-paper p-5 shadow-lg">
          <div className="flex items-start gap-3">
            <span className="w-9 h-9 rounded-full gold-gradient text-ink flex items-center justify-center shrink-0">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 7" /></svg>
            </span>
            <div className="min-w-0">
              <p className="font-serif text-xl leading-tight">{data.outletName || 'No name in the data'}</p>
              <p className="text-gold font-semibold tracking-wide mt-1">{data.outletId}</p>
            </div>
          </div>
          <dl className="mt-4 pt-4 border-t border-paper/15 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            {DETAIL_ROWS.map(([k, label]) => (
              <div key={k} className="contents">
                <dt className="text-paper/55">{label}</dt>
                <dd className="font-semibold min-w-0 break-words">{data[k] || '-'}</dd>
              </div>
            ))}
          </dl>
        </div>
        <Button variant="ghost" className="mt-4 btn-hover" onClick={() => { set({ ...CLEAR, outletId: '' }); setState('idle') }}>
          Change outlet
        </Button>
      </>
    )
  }

  return (
    <>
      <Title n={1} sub="Paste or type the outlet ID. The rest fills in from the outlet data.">Outlet ID</Title>
      <div className="relative anim-rise">
        <input
          className={`${inputClass} text-xl tracking-widest font-semibold pr-12`}
          value={data.outletId}
          onChange={type}
          inputMode="numeric"
          autoComplete="off"
          autoCorrect="off"
          spellCheck="false"
          placeholder="e.g. 1237916"
          autoFocus
        />
        {state === 'looking' && (
          <span className="absolute right-4 top-1/2 -translate-y-1/2 text-gold-dark">
            <Spinner />
          </span>
        )}
      </div>

      {state === 'notfound' && (
        <Notice className="mt-3">Outlet ID {normOutletId(data.outletId)} is not in the outlet data. Check the number.</Notice>
      )}
      {state === 'offline' && (
        <Notice tone="info" className="mt-3">
          No connection, so the outlet details can't be shown. You can carry on. They are filled in from the outlet data when the survey uploads.
        </Notice>
      )}

      <Button variant="quiet" className="mt-4" onClick={() => setAsking(true)}>
        Not on the list?
      </Button>
      {asking && <RequestOutlet initial={data.outletId} onClose={() => setAsking(false)} />}
    </>
  )
}

function RequestOutlet({ initial, onClose }) {
  const looksLikeId = /\d/.test(initial) && !/\s/.test(initial.trim())
  const [form, setForm] = useState({ outletName: looksLikeId ? '' : initial.trim(), outletId: looksLikeId ? initial.trim().toUpperCase() : '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const put = (k) => (e) => setForm({ ...form, [k]: k === 'outletId' ? e.target.value.toUpperCase() : e.target.value })

  async function send() {
    setBusy(true)
    setError('')
    try {
      await requestOutlet({ ...form, location: latestFix() })
      setDone(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      title="Request outlet"
      onClose={onClose}
      footer={
        done ? (
          <Button onClick={onClose}>Close</Button>
        ) : (
          <Button variant="gold" onClick={send} disabled={busy || !form.outletName.trim()}>
            {busy ? <Spinner /> : 'Send'}
          </Button>
        )
      }
    >
      {done ? (
        <div className="anim-rise text-center py-6">
          <p className="font-serif text-xl">Request sent</p>
        </div>
      ) : (
        <>
          <Field label="Outlet name">
            <input className={inputClass} value={form.outletName} onChange={put('outletName')} autoComplete="off" />
          </Field>
          <Field label="Outlet ID">
            <input className={`${inputClass} uppercase`} value={form.outletId} onChange={put('outletId')} autoComplete="off" autoCapitalize="characters" />
          </Field>
          {error && <Notice>{error}</Notice>}
        </>
      )}
    </Sheet>
  )
}
