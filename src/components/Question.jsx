import { useEffect, useRef } from 'react'
import { choicesOf, code, fieldsOf, followOn, partShown, qText, ratingBrands } from '../questionnaire'
import { inputClass } from './ui'

// One question on one screen. `onPicked` runs after a single-choice tap, so the
// survey can move on by itself.

function Check({ on, square }) {
  return (
    <span
      className={`w-6 h-6 shrink-0 flex items-center justify-center transition-all duration-300 ${square ? 'rounded-md' : 'rounded-full'} ${
        on ? 'gold-gradient text-ink scale-100' : 'border-2 border-ink/20 scale-95'
      }`}
    >
      {on && (
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" className="anim-pop">
          <path d="M5 12l5 5L20 7" />
        </svg>
      )}
    </span>
  )
}

function Option({ label, on, onClick, square, i }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      style={{ '--i': i }}
      className={`pick w-full min-h-[58px] flex items-center gap-3.5 rounded-2xl border px-4 py-3 text-left active:scale-[0.985] ${
        on ? 'bg-ink text-paper border-ink shadow-[0_10px_24px_-14px_rgba(0,0,0,.6)]' : 'bg-white border-ink/12 hover:border-gold/70'
      }`}
    >
      <Check on={on} square={square} />
      <span className="flex-1 text-[16.5px] font-semibold leading-snug">{label}</span>
    </button>
  )
}

function Single({ q, a, set, onPicked }) {
  const value = a[q.key]
  const showOther = q.other && value === q.other
  const showFollow = followOn(q, a)
  function choose(v) {
    set({ [q.key]: v })
    // Stay on the screen when the answer opens a box to fill in
    const needsMore = (q.other && v === q.other) || (q.follow && (q.follow.when === 'any' || q.follow.when.includes(v)))
    if (!needsMore) onPicked()
  }
  const opts = choicesOf(q, a)
  return (
    <>
      {q.yesNo && opts.length === 2 ? (
        <div className="grid grid-cols-2 gap-3 anim-rise">
          {opts.map((o, i) => {
            const on = value === o
            return (
              <button
                key={o}
                type="button"
                onClick={() => choose(o)}
                aria-pressed={on}
                className={`pick min-h-[64px] rounded-2xl border text-lg font-semibold active:scale-[0.98] ${
                  on ? (i === 0 ? 'gold-gradient text-ink border-gold shadow-md' : 'bg-ink text-paper border-ink') : 'bg-white border-ink/15'
                }`}
              >
                {o}
              </button>
            )
          })}
        </div>
      ) : (
        <div className="space-y-2.5 stagger">
          {opts.map((o, i) => (
            <Option key={o} i={i} label={o} on={value === o} onClick={() => choose(o)} />
          ))}
        </div>
      )}
      {showOther && (
        <div className="mt-4 anim-rise">
          <input className={inputClass} value={a[q.key + 'Other'] || ''} onChange={(e) => set({ [q.key + 'Other']: e.target.value })} placeholder={q.otherHint || 'Say what'} autoFocus autoComplete="off" />
        </div>
      )}
      {showFollow && (
        <div className="mt-5 space-y-3.5 anim-rise">
          {q.follow.fields.map((f, i) => (
            <label key={f.key} className="block">
              <span className="block text-sm font-semibold text-ink/70 mb-1.5">
                {f.label}
                {f.required && <span className="text-gold-dark"> *</span>}
              </span>
              <input
                className={inputClass}
                value={a[f.key] || ''}
                onChange={(e) => set({ [f.key]: f.inputMode === 'tel' ? e.target.value.replace(/[^\d+ ]/g, '').slice(0, 16) : e.target.value })}
                placeholder={f.placeholder}
                inputMode={f.inputMode}
                type={f.inputMode === 'tel' ? 'tel' : 'text'}
                autoComplete="off"
                autoFocus={i === 0}
              />
            </label>
          ))}
        </div>
      )}
    </>
  )
}

function Multi({ q, a, set }) {
  const list = Array.isArray(a[q.key]) ? a[q.key] : []
  const real = list.filter((x) => x !== q.none)
  const mainRef = useRef(null)
  const showMain = !!q.main && real.length >= 2
  // Bring "Which matters most?" into view the moment it appears
  useEffect(() => {
    if (showMain) setTimeout(() => mainRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 120)
  }, [showMain])
  function toggle(o) {
    let next
    if (o === q.none) next = list.includes(o) ? [] : [o]
    else next = list.includes(o) ? list.filter((x) => x !== o) : [...list.filter((x) => x !== q.none), o]
    const patch = { [q.key]: next }
    if (q.main && !next.includes(a[q.main.key])) patch[q.main.key] = ''
    set(patch)
  }
  return (
    <>
      {q.icons ? (
        <>
          <p className="text-sm text-ink/55 -mt-3 mb-3 text-right">{list.length ? `${list.length} selected` : ''}</p>
          <div className="grid grid-cols-2 gap-2.5 stagger">
            {choicesOf(q, a).map((o, i) => {
              const on = list.includes(o)
              return (
                <button
                  key={o}
                  type="button"
                  style={{ '--i': i }}
                  onClick={() => toggle(o)}
                  aria-pressed={on}
                  className={`pick relative min-h-[92px] rounded-2xl border p-3 flex flex-col items-start justify-between text-left active:scale-[0.97] ${
                    on ? 'bg-ink text-paper border-ink' : 'bg-white border-ink/15'
                  }`}
                >
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={on ? 'text-gold' : 'text-ink/70'}>
                    {VIS_ICON[code(o)] || VIS_ICON.default}
                  </svg>
                  <span className="text-[15px] font-semibold leading-tight pr-6">{o}</span>
                  <span className={`absolute top-3 right-3 w-6 h-6 rounded-full flex items-center justify-center ${on ? 'gold-gradient text-ink' : 'border-2 border-ink/20'}`}>
                    {on && (
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 7" /></svg>
                    )}
                  </span>
                </button>
              )
            })}
          </div>
        </>
      ) : (
        <div className="space-y-2.5 stagger">
          {choicesOf(q, a).map((o, i) => (
            <Option key={o} i={i} square label={o} on={list.includes(o)} onClick={() => toggle(o)} />
          ))}
        </div>
      )}
      {showMain && (
        <div ref={mainRef} className="mt-6 anim-rise scroll-mb-4">
          <p className="text-sm font-semibold text-ink/70 mb-2.5">{q.main.label}</p>
          <div className="flex flex-wrap gap-2">
            {real.map((o) => {
              const on = a[q.main.key] === o
              return (
                <button
                  key={o}
                  type="button"
                  onClick={() => set({ [q.main.key]: o })}
                  aria-pressed={on}
                  className={`pick min-h-[46px] rounded-full border px-4 text-[15px] font-semibold active:scale-[0.97] ${on ? 'gold-gradient text-ink border-gold shadow-md' : 'bg-white border-ink/15 hover:border-gold/70'}`}
                >
                  {o}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </>
  )
}

function Stepper({ label, unit, value, onChange, max, digits = 4 }) {
  const n = value === '' || value == null ? null : Number(value)
  const put = (v) => onChange(v == null ? '' : String(Math.max(0, max != null ? Math.min(max, v) : v)))
  return (
    <div className="flex items-center gap-2 rounded-2xl bg-white border border-ink/12 pl-4 pr-2 py-2">
      <span className="flex-1 min-w-0">
        <span className="block text-[16.5px] font-semibold truncate">{label}</span>
        <span className="block text-[11px] uppercase tracking-wider text-ink/45">{unit}</span>
      </span>
      <button type="button" onClick={() => put(n == null ? null : n - 1 < 0 ? null : n - 1)} disabled={n == null} className="w-11 h-11 shrink-0 rounded-xl bg-mist text-2xl leading-none disabled:opacity-30" aria-label={`Less ${label}`}>
        −
      </button>
      <input
        className={`${digits > 4 ? 'w-24' : 'w-16'} h-11 shrink-0 rounded-xl border border-ink/15 text-center text-lg font-semibold outline-none focus:border-gold`}
        inputMode="numeric"
        pattern="[0-9]*"
        value={value ?? ''}
        placeholder="–"
        onChange={(e) => {
          const t = e.target.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, digits)
          put(t === '' ? null : Number(t))
        }}
        aria-label={label}
      />
      <button type="button" onClick={() => put(n == null ? 1 : n + 1)} className="w-11 h-11 shrink-0 rounded-xl bg-ink text-paper text-2xl leading-none" aria-label={`More ${label}`}>
        +
      </button>
    </div>
  )
}

function Numbers({ q, a, set }) {
  const fields = fieldsOf(q, a)
  const sum = fields.reduce((s, f) => s + (Number(a[f.key]) || 0), 0)
  return (
    <>
      <div className="space-y-2.5 stagger">
        {fields.map((f, i) => (
          <div key={f.key} style={{ '--i': i }}>
            <Stepper label={f.label} unit={f.unit || q.unit} max={q.max} digits={q.digits} value={a[f.key]} onChange={(v) => set({ [f.key]: v })} />
          </div>
        ))}
      </div>
      {q.total && sum > q.total && <p className="mt-3 text-sm text-gold-dark font-semibold anim-rise">Together that's {sum}. It can't be more than {q.total}.</p>}
      {(q.lte || []).map(([x, y]) => {
        const fx = q.fields.find((f) => f.key === x), fy = q.fields.find((f) => f.key === y)
        return a[x] !== '' && a[x] != null && a[y] !== '' && a[y] != null && Number(a[x]) > Number(a[y]) ? (
          <p key={x} className="mt-3 text-sm text-gold-dark font-semibold anim-rise">"{fx.label}" can't be more than "{fy.label}".</p>
        ) : null
      })}
    </>
  )
}

function Scale({ value, onChange, label }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-[76px] shrink-0 text-sm font-semibold text-ink/75">{label}</span>
      <div className="flex-1 grid grid-cols-5 gap-1.5">
        {[1, 2, 3, 4, 5].map((n) => {
          const on = Number(value) === n
          return (
            <button
              key={n}
              type="button"
              onClick={() => onChange(on ? '' : n)}
              aria-pressed={on}
              aria-label={`${label} ${n}`}
              className={`h-11 rounded-xl text-[17px] font-semibold active:scale-95 ${on ? 'gold-gradient text-ink shadow-md' : 'bg-mist text-ink/70 hover:bg-gold/15'}`}
            >
              {n}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Rating({ q, a, set }) {
  const rowsRef = useRef([])
  const brands = ratingBrands(q, a)
  const key = (r, b) => `${q.prefix}${r}${code(b)}`
  const filled = (x, k) => x[k] != null && x[k] !== ''
  const rowDone = (x, r) => brands.every((b) => filled(x, key(r, b)))
  // When a row is complete, bring the next row into view
  function rate(i, k, v) {
    const [r] = q.rows[i]
    const next = { ...a, [k]: v }
    set({ [k]: v })
    if (!rowDone(a, r) && rowDone(next, r) && rowsRef.current[i + 1]) setTimeout(() => rowsRef.current[i + 1]?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 180)
  }
  return (
    <div className="space-y-3 stagger">
      {q.rows.map(([r, label], i) => {
        const done = rowDone(a, r)
        return (
          <div key={r} ref={(el) => (rowsRef.current[i] = el)} style={{ '--i': i }} className={`rounded-2xl border p-3.5 transition-colors ${done ? 'border-gold/50 bg-gold/[0.04]' : 'border-ink/12 bg-white'}`}>
            <p className="font-serif text-lg mb-2.5 flex items-center gap-2">
              {label}
              {done && <span className="w-2 h-2 rounded-full bg-gold" />}
            </p>
            <div className="space-y-2">
              {brands.map((b) => (
                <Scale key={b || 'all'} label={b || 'Score'} value={a[key(r, b)]} onChange={(v) => rate(i, key(r, b), v)} />
              ))}
            </div>
          </div>
        )
      })}
      <div className="flex justify-between text-[11px] uppercase tracking-wider text-ink/45 px-1 pt-1">
        <span>1 very poor</span>
        <span>5 excellent</span>
      </div>
    </div>
  )
}

function Pair({ q, a, set, onPicked }) {
  function pick(part, v) {
    const next = { ...a, [part.key]: v }
    set({ [part.key]: v })
    if (q.parts.every((p) => !partShown(p, next) || (next[p.key] != null && next[p.key] !== ''))) onPicked()
  }
  return (
    <div className="space-y-6">
      {q.parts.map((part) =>
        !partShown(part, a) ? null : (
          <div key={part.key} className="anim-rise">
            <p className="text-sm font-semibold text-ink/70 mb-2.5">{part.label}</p>
            <div className="grid grid-cols-2 gap-2.5">
              {choicesOf(part, a).map((o) => {
                const on = a[part.key] === o
                return (
                  <button
                    key={o}
                    type="button"
                    onClick={() => pick(part, o)}
                    aria-pressed={on}
                    className={`pick min-h-[54px] rounded-2xl border px-3 py-2 text-[16px] font-semibold leading-tight active:scale-[0.97] ${on ? 'bg-ink text-paper border-ink' : 'bg-white border-ink/12 hover:border-gold/70'}`}
                  >
                    {o}
                  </button>
                )
              })}
            </div>
          </div>
        ),
      )}
    </div>
  )
}

function Text({ q, a, set }) {
  return (
    <textarea
      className="w-full min-h-[150px] rounded-2xl border border-ink/15 bg-white px-4 py-3.5 text-[16.5px] leading-relaxed outline-none focus:border-gold resize-none anim-rise"
      value={a[q.key] || ''}
      onChange={(e) => set({ [q.key]: e.target.value.slice(0, 500) })}
      placeholder={q.placeholder}
      autoComplete="off"
    />
  )
}

// Line icons for the POSM tiles, by answer code
const VIS_ICON = {
  ABSPoster: <><rect x="5" y="3" width="14" height="18" rx="1.5" /><path d="M8 7h8M8 11h8M8 15h5" /></>,
  PaperPoster: <><path d="M6 3h9l3 3v15H6z" /><path d="M15 3v3h3" /><path d="M9 11h6M9 15h4" /></>,
  BottleCutout: <><path d="M10 2h4v4l1.5 2.5V20a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2V8.5L10 6z" /><path d="M8.5 12h7" /></>,
  Banner: <><path d="M4 4h16v10l-8 3-8-3z" /><path d="M4 4v17M20 4v17" /></>,
  TableCloth: <><path d="M3 9h18l-2 5H5z" /><path d="M7 14v6M17 14v6" /></>,
  LEDLight: <><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5.9 1.2.9 2.1h5.2c0-.9.3-1.6.9-2.1A6 6 0 0 0 12 3z" /></>,
  Fridge: <><rect x="6" y="2" width="12" height="20" rx="2" /><path d="M6 10h12M9 5v2M9 13v3" /></>,
  default: <><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M9 12l2 2 4-4" /></>,
}

// Tap brands in order of sales; tap again to take one out and close the gap
function Rank({ q, a, set }) {
  const order = Array.isArray(a[q.key]) ? a[q.key] : []
  const tap = (b) => set({ [q.key]: order.includes(b) ? order.filter((x) => x !== b) : [...order, b] })
  return (
    <div className="space-y-2.5 stagger">
      {choicesOf(q, a).map((b, i) => {
        const rank = order.indexOf(b) + 1
        const on = rank > 0
        return (
          <button
            key={b}
            style={{ '--i': i }}
            type="button"
            onClick={() => tap(b)}
            aria-pressed={on}
            className={`pick w-full min-h-[58px] flex items-center gap-3 rounded-2xl border px-3 text-left active:scale-[0.98] ${on ? 'bg-ink text-paper border-ink' : 'bg-white border-ink/15'}`}
          >
            <span className={`w-9 h-9 shrink-0 rounded-full flex items-center justify-center font-serif text-lg ${on ? 'gold-gradient text-ink' : 'border-2 border-dashed border-ink/20 text-transparent'}`}>
              {on ? <span key={rank} className="anim-pop">{rank}</span> : '·'}
            </span>
            <span className="flex-1 text-[17px] font-semibold">{b}</span>
            {q.ours === b && <span className="text-[10px] font-bold tracking-widest rounded-full px-2 py-1 gold-gradient text-ink">OURS</span>}
          </button>
        )
      })}
    </div>
  )
}

const BODY = { rank: Rank, single: Single, multi: Multi, numbers: Numbers, rating: Rating, pair: Pair, text: Text }

export default function Question({ q, a, set, onPicked, eyebrow }) {
  const Body = BODY[q.type]
  return (
    <>
      <div className="mb-6 anim-rise">
        <p className="text-xs uppercase tracking-[0.14em] text-gold-dark font-semibold">{eyebrow}</p>
        <h2 className="font-serif text-[26px] mt-1.5 leading-[1.18]">{qText(q, a)}</h2>
        {q.hint && <p className="text-sm text-ink/55 mt-1.5">{q.hint}</p>}
      </div>
      <Body q={q} a={a} set={set} onPicked={onPicked} />
    </>
  )
}
