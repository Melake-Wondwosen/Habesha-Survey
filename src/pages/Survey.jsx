import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { flushQueue } from '../api'
import { getFix, latestFix, locationError, locationMessage } from '../location'
import { setActivity } from '../presence'
import { RETURN_HOME_MS } from '../config'
import { clearDraft, countDone, getDraft, getUser, pushQueue, setDraft } from '../storage'
import { Button, Sheet, Spinner } from '../components/ui'
import { StepOutlet } from '../components/steps'
import Question from '../components/Question'
import { QUESTIONS, SECTIONS, answered, answersForSheet, isShown, pruneHidden } from '../questionnaire'

const EMPTY = { outletName: '', outletId: '', division: '', agent: '', parentTerritory: '', territory: '', area: '', picked: false, offline: false, answers: {}, skipped: [] }

// The screens of one survey, worked out from the answers so far
function buildSteps(d) {
  const steps = [{ id: 'outlet', kind: 'outlet' }]
  // Only the questions this outlet gets, so the count matches what the BE will see
  const shown = QUESTIONS.filter((q) => isShown(q, d.answers))
  SECTIONS.forEach((s, si) => {
    const mine = shown.filter((q) => q.section === s.id)
    // A section with an intro text gets its own opening screen (with a skip link)
    if (s.intro) steps.push({ id: 'intro-' + s.id, kind: 'intro', section: s, n: si + 1, count: mine.length })
    if (d.skipped.includes(s.id)) return
    mine.forEach((q, i) => steps.push({ id: q.key, kind: 'question', q, section: s, n: i + 1, of: mine.length }))
  })
  steps.push({ id: 'review', kind: 'review' })
  return steps
}

function ready(step, d) {
  if (step.kind === 'outlet') return d.outletId.trim() !== '' && (d.picked || d.offline)
  if (step.kind === 'question') return answered(step.q, d.answers)
  return true
}

function makeId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let tail = ''
  for (let i = 0; i < 6; i++) tail += chars[Math.floor(Math.random() * chars.length)]
  return `SRV-${Date.now()}-${tail}`
}

function buildRecord(d, user, location, start) {
  return {
    id: makeId(),
    date: new Date().toISOString(),
    baId: user.id,
    baName: user.name,
    token: user.token,
    location: location ? { lat: location.lat, lng: location.lng, accuracy: location.accuracy } : null,
    outletId: d.outletId.trim().toUpperCase(),
    outletName: d.outletName.trim(),
    division: d.division,
    agent: d.agent,
    parentTerritory: d.parentTerritory,
    territory: d.territory,
    area: d.area,
    startedAt: start.at,
    startLocation: start.fix ? { lat: start.fix.lat, lng: start.fix.lng, accuracy: start.fix.accuracy } : null,
    skipped: SECTIONS.filter((s) => d.skipped.includes(s.id)).map((s) => s.short).join(', '),
    answers: answersForSheet(d.answers, d.skipped),
  }
}

const SECTION_ICON = {
  brands: <><path d="M9 3h6v4l2 3v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V10l2-3z" /><path d="M7 13h10" /></>,
  visibility: <><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="3.2" /></>,
}

export default function Survey() {
  const navigate = useNavigate()
  // Pick up a survey that was left part-way
  const [draft] = useState(() => {
    const d = getDraft()
    return d && d.stepId ? d : null
  })
  const [data, setData] = useState(() => (draft ? { ...EMPTY, ...draft.data } : EMPTY))
  const [stepId, setStepId] = useState(draft?.stepId ?? 'outlet')
  const [dir, setDir] = useState(1)
  const [status, setStatus] = useState('idle') // idle | sending | saved | queued
  const [error, setError] = useState('')
  const [advance, setAdvance] = useState(0)
  const scroller = useRef(null)

  const steps = useMemo(() => buildSteps(data), [data])
  let index = steps.findIndex((s) => s.id === stepId)
  if (index < 0) index = 0
  const step = steps[index]
  const isLast = step.kind === 'review'
  const canGo = ready(step, data)

  // Outlet fields sit on the survey; answers go through pruneHidden so a changed
  // answer clears the questions it no longer leads to
  const setOutlet = (patch) => setData((d) => ({ ...d, ...patch }))
  const setAnswer = (patch) => setData((d) => ({ ...d, answers: pruneHidden({ ...d.answers, ...patch }) }))

  function goTo(id, d) {
    const to = steps.findIndex((s) => s.id === id)
    setDir(d ?? (to >= index ? 1 : -1))
    setStepId(id)
  }
  const next = () => index < steps.length - 1 && goTo(steps[index + 1].id, 1)
  const back = () => index > 0 && goTo(steps[index - 1].id, -1)

  // A single-choice tap moves on by itself, after the tick has shown
  useEffect(() => {
    if (!advance) return
    const t = setTimeout(next, 320)
    return () => clearTimeout(t)
  }, [advance])

  function startSection(id) {
    if (!data.skipped.includes(id)) return next()
    // Un-skipping adds the section's questions back; move on once they're in
    setData((d) => ({ ...d, skipped: d.skipped.filter((x) => x !== id) }))
    setAdvance((n) => n + 1)
  }
  function skipSection(id) {
    const after = steps.slice(index + 1).find((s) => s.kind !== 'question' || s.section.id !== id)
    setData((d) => ({ ...d, skipped: d.skipped.includes(id) ? d.skipped : [...d.skipped, id] }))
    setDir(1)
    setStepId(after ? after.id : 'review')
  }

  // Start time and location are taken the moment the survey opens.
  // A resumed survey keeps its original start time and location.
  const start = useRef(draft?.start || { at: new Date().toISOString(), fix: null })
  const [startFix, setStartFix] = useState(start.current.fix)
  const [startLoc, setStartLoc] = useState(start.current.fix ? 'ok' : 'finding') // finding | ok | off
  useEffect(() => {
    if (start.current.fix) return
    let live = true
    getFix()
      .then((f) => {
        start.current.fix = f
        if (live) {
          setStartFix(f)
          setStartLoc('ok')
        }
      })
      .catch((err) => {
        // Weak signal: use the last fix if it's under two minutes old
        const f = latestFix()
        if (err?.code !== 1 && f && Date.now() - f.at < 120000) {
          start.current.fix = f
          if (live) {
            setStartFix(f)
            setStartLoc('ok')
          }
        } else if (live) setStartLoc('off')
      })
    return () => {
      live = false
    }
  }, [])
  const startTime = new Date(start.current.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

  const where =
    step.kind === 'question' ? `${step.section.short} · ${step.n} of ${step.of}` : step.kind === 'intro' ? step.section.title : step.kind === 'review' ? 'Ready to send' : 'Outlet'

  // Save progress after every change
  const touched = stepId !== 'outlet' || JSON.stringify(data) !== JSON.stringify(EMPTY)
  const finished = useRef(false)
  useEffect(() => {
    if (finished.current || !touched) return
    setDraft({ baId: getUser()?.id, data, stepId, where, start: start.current, savedAt: Date.now() })
  }, [data, stepId, startFix])

  useEffect(() => {
    scroller.current?.scrollTo(0, 0)
    const outlet = data.outletId.trim() ? ` at ${data.outletName.trim() || 'outlet'} (${data.outletId.trim()})` : ''
    setActivity(stepId === 'outlet' ? 'Starting a survey' : `Surveying${outlet}: ${where}`)
  }, [stepId])

  // In-app dialog, since some browsers and embedded views block window.confirm
  const [leaving, setLeaving] = useState(false)
  function abandon() {
    if (touched) setLeaving(true)
    else navigate('/', { replace: true })
  }
  function discard() {
    finished.current = true
    clearDraft()
    navigate('/', { replace: true })
  }

  // Submitting never waits on the network. The survey goes into the phone's
  // queue, the BE sees it saved, and the upload runs in the background.
  async function submit() {
    setStatus('sending')
    setError('')
    if (locationError()?.code === 1) {
      setError(locationMessage(locationError()))
      setStatus('idle')
      return
    }
    // Use the running GPS fix. Only if it's stale, give a fresh one 4 seconds.
    let fix = latestFix()
    if (!fix || Date.now() - fix.at > 5 * 60000) {
      fix = await Promise.race([getFix().catch(() => null), new Promise((r) => setTimeout(() => r(null), 4000))])
      fix = fix || latestFix() || start.current.fix
    }
    const record = buildRecord(data, getUser(), fix, start.current)
    finished.current = true
    pushQueue(record)
    clearDraft()
    countDone()
    setActivity(`Submitted survey at ${record.outletName || 'outlet'} (${record.outletId})`, true)
    setStatus(navigator.onLine ? 'saved' : 'queued')
    flushQueue()
    setTimeout(() => navigate('/', { replace: true }), RETURN_HOME_MS)
  }

  if (status === 'saved' || status === 'queued') {
    const saved = status === 'saved'
    return (
      <main className="min-h-full flex flex-col items-center justify-center px-8 text-center safe-top safe-bottom">
        <div className={`anim-pop w-24 h-24 rounded-full flex items-center justify-center shadow-lg ${saved ? 'gold-gradient text-ink' : 'bg-mist text-ink'}`}>
          {saved ? (
            <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path className="anim-draw" d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          ) : (
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3v12" /><path className="anim-draw" d="M7 10l5 5 5-5" /><path d="M5 20h14" />
            </svg>
          )}
        </div>
        <h2 className="anim-rise font-serif text-2xl mt-6" style={{ animationDelay: '120ms' }}>{saved ? 'Survey saved. Thank you.' : 'Saved on the phone'}</h2>
        {!saved && <p className="anim-rise text-ink/65 mt-2" style={{ animationDelay: '200ms' }}>Uploads when online</p>}
      </main>
    )
  }

  const progress = steps.length > 1 ? index / (steps.length - 1) : 0
  const sectionNow = step.section?.id

  return (
    <main className="h-full flex flex-col safe-top anim-fade">
      <header className="bg-ink text-paper px-4 pt-3 pb-4">
        <div className="max-w-md mx-auto">
          <div className="flex items-center justify-between">
            <p className="text-xs uppercase tracking-wider text-gold font-semibold">Outlet Survey</p>
            <button type="button" onClick={abandon} className="w-10 h-10 -mr-2 rounded-full text-2xl text-paper/80" aria-label="Leave survey">
              ×
            </button>
          </div>
          <p className="text-xs text-paper/60 -mt-1 mb-3 truncate">
            Started {startTime}
            <span className="text-paper/30"> · </span>
            {startLoc === 'ok' ? <span className="text-gold">Location ±{startFix.accuracy} m</span> : startLoc === 'finding' ? 'Getting location…' : 'No location'}
          </p>
          <div className="h-1.5 rounded-full bg-paper/15 overflow-hidden">
            <div className="h-full rounded-full gold-gradient transition-[width] duration-500 ease-[cubic-bezier(.22,1,.36,1)]" style={{ width: `${Math.max(4, progress * 100)}%` }} />
          </div>
          <div className="mt-2.5 grid gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide" style={{ gridTemplateColumns: `repeat(${SECTIONS.length + 2}, minmax(0, 1fr))` }}>
            {[{ id: '_outlet', tab: 'Outlet' }, ...SECTIONS, { id: '_review', tab: 'Review' }].map((s) => {
              const skipped = data.skipped.includes(s.id)
              const first = s.id === '_outlet' ? 0 : s.id === '_review' ? steps.length - 1 : steps.findIndex((x) => x.section?.id === s.id)
              const last = s.id === '_outlet' ? 0 : s.id === '_review' ? steps.length - 1 : steps.length - 1 - [...steps].reverse().findIndex((x) => x.section?.id === s.id)
              const state = index >= first && index <= last && first >= 0 ? 'now' : index > last && first >= 0 ? 'done' : 'todo'
              return (
                <span key={s.id} className={`truncate transition-colors ${state === 'now' ? 'text-gold' : state === 'done' ? 'text-paper/70' : 'text-paper/30'} ${skipped ? 'line-through' : ''}`}>
                  {s.tab}
                </span>
              )
            })}
          </div>
        </div>
      </header>

      <div ref={scroller} className="flex-1 overflow-y-auto">
        <div className="max-w-md mx-auto px-5 py-7">
          <div key={step.id} className={dir > 0 ? 'anim-slide-r' : 'anim-slide-l'}>
            {step.kind === 'outlet' && <StepOutlet data={data} set={setOutlet} />}
            {step.kind === 'question' && (
              <Question q={step.q} a={data.answers} set={setAnswer} eyebrow={`${step.section.short} · ${step.n} of ${step.of}`} onPicked={() => setAdvance((n) => n + 1)} />
            )}
            {step.kind === 'intro' && <Intro step={step} skipped={data.skipped.includes(step.section.id)} onSkip={() => skipSection(step.section.id)} />}
            {step.kind === 'review' && <Review data={data} steps={steps} onEdit={(id) => goTo(id, -1)} />}
          </div>
        </div>
      </div>

      <footer className="border-t border-ink/10 bg-paper px-5 pt-3 safe-bottom">
        <div className="max-w-md mx-auto space-y-2">
          {error && <p className="rounded-xl bg-paper border border-ink/15 border-l-4 border-l-gold text-ink text-sm px-4 py-3">{error}</p>}
          <div className="flex gap-3">
            {index > 0 && (
              <Button variant="ghost" className="w-auto! flex-[0_0_32%]" onClick={back} disabled={status === 'sending'}>
                Back
              </Button>
            )}
            {isLast ? (
              <Button variant="gold" onClick={submit} disabled={status === 'sending'}>
                {status === 'sending' ? <Spinner /> : 'Submit survey'}
              </Button>
            ) : step.kind === 'intro' ? (
              <Button onClick={() => startSection(step.section.id)}>Start</Button>
            ) : (
              <Button onClick={next} disabled={!canGo}>
                {step.kind === 'question' && steps[index + 1]?.kind !== 'question' ? 'Finish section' : 'Next'}
              </Button>
            )}
          </div>
        </div>
      </footer>
      {leaving && (
        <Sheet
          title="Leave this survey?"
          onClose={() => setLeaving(false)}
          footer={
            <div className="space-y-2">
              <Button variant="gold" onClick={() => navigate('/', { replace: true })}>
                Save and continue later
              </Button>
              <div className="grid grid-cols-2 gap-3">
                <Button variant="ghost" onClick={() => setLeaving(false)}>
                  Stay
                </Button>
                <Button onClick={discard}>Discard</Button>
              </div>
            </div>
          }
        >
          <p className="text-sm text-ink/70">Your answers are saved on the phone. You can carry on from the home screen.</p>
        </Sheet>
      )}
    </main>
  )
}

function Intro({ step, skipped, onSkip }) {
  const s = step.section
  return (
    <div className="pt-4 text-center">
      <div className="anim-pop mx-auto w-20 h-20 rounded-full bg-ink text-gold flex items-center justify-center shadow-lg">
        <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          {SECTION_ICON[s.id]}
        </svg>
      </div>
      <p className="anim-rise mt-6 text-xs uppercase tracking-[0.16em] text-gold-dark font-semibold" style={{ animationDelay: '80ms' }}>
        Section {step.n} of {SECTIONS.length}
      </p>
      <h2 className="anim-rise font-serif text-[30px] leading-tight mt-1.5" style={{ animationDelay: '120ms' }}>
        {s.title}
      </h2>
      <p className="anim-rise text-ink/60 mt-3 leading-relaxed max-w-xs mx-auto" style={{ animationDelay: '160ms' }}>
        {s.intro}
      </p>
      <p className="anim-rise text-sm text-ink/45 mt-2" style={{ animationDelay: '200ms' }}>
        {step.count} {step.count === 1 ? 'question' : 'questions'}
      </p>
      {skipped && <p className="anim-rise mt-5 text-sm font-semibold text-gold-dark">Skipped. Press Start to answer it after all.</p>}
      {s.skipLabel && <button type="button" onClick={onSkip} className="anim-rise mt-8 text-sm text-ink/55 underline underline-offset-4 min-h-[44px] px-3 hover:text-ink" style={{ animationDelay: '240ms' }}>
        {s.skipLabel}
      </button>}
    </div>
  )
}

function Review({ data, steps, onEdit }) {
  return (
    <div>
      <div className="mb-6 anim-rise">
        <p className="text-xs uppercase tracking-[0.14em] text-gold-dark font-semibold">Last step</p>
        <h2 className="font-serif text-[28px] mt-1.5 leading-tight">Ready to send</h2>
        <p className="text-sm text-ink/55 mt-1.5">Check the outlet and the sections, then submit.</p>
      </div>
      <div className="rounded-2xl bg-ink text-paper p-5 anim-pop">
        <p className="font-serif text-xl leading-tight">{data.outletName || 'Outlet'}</p>
        <p className="text-gold text-sm font-semibold mt-1">
          {data.outletId}
          {data.territory && <span className="text-paper/60 font-normal"> · {data.territory}</span>}
        </p>
        {data.division && <p className="text-sm text-paper/75 mt-3 pt-3 border-t border-paper/15">{[data.division, data.agent].filter(Boolean).join(' · ')}</p>}
      </div>
      <ul className="mt-4 space-y-2.5 stagger">
        {SECTIONS.map((s, i) => {
          const skipped = data.skipped.includes(s.id)
          const qs = steps.filter((x) => x.kind === 'question' && x.section.id === s.id)
          const done = qs.filter((x) => answered(x.q, data.answers)).length
          return (
            <li key={s.id} style={{ '--i': i }}>
              <button type="button" onClick={() => onEdit(s.intro ? 'intro-' + s.id : qs[0]?.id)} disabled={!s.intro && !qs.length} className="pick w-full flex items-center gap-3 rounded-2xl bg-white border border-ink/12 px-4 py-3.5 text-left hover:border-gold/70">
                <span className={`w-9 h-9 shrink-0 rounded-full flex items-center justify-center ${skipped ? 'bg-mist text-ink/40' : 'gold-gradient text-ink'}`}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    {SECTION_ICON[s.id]}
                  </svg>
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold">{s.title}</span>
                  <span className="block text-xs text-ink/55">{skipped ? s.skipLabel : `${done} of ${qs.length} answered`}</span>
                  {!skipped && <span className="block text-sm text-ink/75 mt-1 truncate">{summary(s.id, data.answers)}</span>}
                </span>
                <span className="text-sm text-gold-dark font-semibold">Edit</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// One line per section on the review screen
function summary(id, a) {
  if (id === 'brands') {
    const r = Array.isArray(a.b_rank) ? a.b_rank : []
    return r.length ? r.map((b, i) => `${i + 1}. ${b}`).join('  ') : 'No brands ranked'
  }
  if (id === 'visibility') {
    if (a.posm === 'No') return 'No Habesha POSM'
    const list = Array.isArray(a.v_posmItems) ? a.v_posmItems : []
    return a.posm === 'Yes' ? (list.length ? list.join(', ') : 'POSM: pieces not picked') : 'Not answered'
  }
  return ''
}
