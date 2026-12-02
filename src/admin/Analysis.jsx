import { useCallback, useEffect, useMemo, useState } from 'react'
import { managerData } from '../api'
import { QUESTIONS, SECTIONS, brandsOf, code, qTitle } from '../questionnaire'
import { latestPerOutlet, marketShare, num, pct, text } from '../manager/calc'
import { Notice, Spinner } from '../components/ui'

const PERIODS = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: 'all', label: 'All' },
]
const GROUPS = [
  { key: 'division', label: 'Division' },
  { key: 'agent', label: 'Agent' },
  { key: 'territory', label: 'Territory' },
  { key: 'baName', label: 'BE' },
]
const ours = () => brandsOf().find((b) => b.ours) || { key: 'Habesha', label: 'Habesha' }
// The POSM pieces, from the visibility question (so an admin's new piece is counted)
const posmItems = () => {
  const q = QUESTIONS.find((x) => x.flagPrefix === 'posm')
  return q ? q.options.map((label) => ({ key: code(label), label })) : []
}

function dayStart(offsetDays = 0) {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - offsetDays)
  return d
}
function periodFrom(key) {
  if (key === 'today') return dayStart().toISOString()
  if (key === '7d') return dayStart(6).toISOString()
  if (key === '30d') return dayStart(29).toISOString()
  return ''
}
const label = (v) => text(v).trim() || 'Not set'
const fmt = (n) => (n == null ? '–' : Math.round(n).toLocaleString())

// Habesha POSM across the latest survey per outlet. Older surveys without the
// question are left out of the base.
function posmStats(outlets) {
  const asked = outlets.filter((s) => s.posm === 'Yes' || s.posm === 'No')
  const yes = asked.filter((s) => s.posm === 'Yes')
  const n = asked.length
  return {
    asked: n,
    rate: n ? yes.length / n : null,
    items: posmItems().map((it) => {
      const c = asked.filter((s) => Number(s['posm' + it.key]) === 1).length
      return { ...it, count: c, rate: n ? c / n : null }
    }),
  }
}

// Volume share for one brand inside a group, using the same rule as the
// market share table: only outlets where every brand sold has a crate count.
function brandStats(surveys) {
  const share = marketShare(surveys)
  const ours = share.rows.find((r) => r.ours)
  const top = [...share.rows].sort((a, b) => (b.volumeShare ?? -1) - (a.volumeShare ?? -1) || b.topCount - a.topCount)[0]
  return { share, ours, top: top && (top.volumeShare || top.topCount) ? top : null }
}

export default function Analysis() {
  const [period, setPeriod] = useState('7d')
  const [division, setDivision] = useState('')
  const [group, setGroup] = useState('division')
  const [surveys, setSurveys] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setBusy(true)
    try {
      // trackFrom = now keeps the GPS trail out of the reply; this screen doesn't use it
      const d = await managerData(periodFrom(period), new Date().toISOString())
      setSurveys(d.surveys || [])
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }, [period])

  useEffect(() => {
    load()
  }, [load])

  const divisions = useMemo(() => [...new Set((surveys || []).map((s) => label(s.division)))].sort(), [surveys])
  const rows = useMemo(() => (surveys || []).filter((s) => !division || label(s.division) === division), [surveys, division])
  const outlets = useMemo(() => latestPerOutlet(rows), [rows])
  const stats = useMemo(() => brandStats(rows), [rows])
  const bas = useMemo(() => new Set(rows.map((s) => text(s.baId))).size, [rows])
  const posm = useMemo(() => posmStats(outlets), [outlets])

  const groups = useMemo(() => {
    const by = new Map()
    for (const s of rows) {
      const k = label(s[group])
      if (!by.has(k)) by.set(k, [])
      by.get(k).push(s)
    }
    return [...by.entries()]
      .map(([name, list]) => {
        const st = brandStats(list)
        return { name, surveys: list.length, outlets: st.share.outlets, crates: st.share.totalCrates, ours: st.ours, top: st.top, posm: posmStats(latestPerOutlet(list)).rate }
      })
      .sort((a, b) => b.outlets - a.outlets || b.surveys - a.surveys)
  }, [rows, group])

  // Surveys per day across the period (max 30 bars)
  const daily = useMemo(() => {
    const days = period === 'today' ? 1 : period === '7d' ? 7 : 30
    const out = []
    for (let i = days - 1; i >= 0; i--) {
      const d0 = dayStart(i).getTime()
      const d1 = d0 + 864e5
      out.push({ day: new Date(d0), n: rows.filter((s) => { const t = new Date(s.date).getTime(); return t >= d0 && t < d1 }).length })
    }
    return out
  }, [rows, period])
  const maxDay = Math.max(1, ...daily.map((d) => d.n))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-full bg-white border border-ink/10 p-1">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPeriod(p.key)}
              className={`px-3.5 h-9 rounded-full text-sm font-semibold transition-colors ${period === p.key ? 'bg-ink text-paper' : 'text-ink/60 hover:text-ink'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <select
          value={division}
          onChange={(e) => setDivision(e.target.value)}
          className="h-11 rounded-full bg-white border border-ink/10 px-4 text-sm font-semibold outline-none focus:border-gold"
        >
          <option value="">All divisions</option>
          {divisions.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={load}
          disabled={busy}
          className="btn-hover ml-auto h-11 px-4 rounded-full border border-ink/15 text-sm font-semibold hover:border-gold disabled:opacity-60"
        >
          {busy ? <Spinner /> : 'Refresh'}
        </button>
      </div>

      {error && <Notice>{error}</Notice>}
      {!surveys && !error && <div className="skeleton h-40 rounded-2xl" />}

      {surveys && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <Tile label="Surveys" value={fmt(rows.length)} />
            <Tile label="Outlets" value={fmt(outlets.length)} />
            <Tile label="Active BEs" value={fmt(bas)} />
            <Tile label={`${ours().label} selling in`} value={pct(stats.ours?.sellingIn)} gold />
            <Tile label={`${ours().label} ranked #1`} value={pct(stats.ours?.topIn)} gold />
            <Tile label={`${ours().label} volume share`} value={pct(stats.ours?.volumeShare)} gold />
          </div>

          {!rows.length ? (
            <p className="rounded-2xl bg-white border border-ink/10 p-8 text-center text-ink/60">No surveys in this period.</p>
          ) : (
            <>
              <Card title="Market share" sub={`${stats.share.outlets} outlets · ${fmt(stats.share.totalCrates)} crates a week from ${stats.share.volumeOutlets} outlets with full counts`}>
                <div className="overflow-x-auto -mx-1">
                  <table className="w-full text-sm min-w-[560px]">
                    <thead>
                      <tr className="text-[11px] uppercase tracking-wider text-gold-dark text-left">
                        <th className="py-2 px-1 font-semibold">Brand</th>
                        <th className="py-2 px-1 font-semibold w-[38%]">Volume share</th>
                        <th className="py-2 px-1 font-semibold text-right">Crates/week</th>
                        <th className="py-2 px-1 font-semibold text-right">Selling in</th>
                        <th className="py-2 px-1 font-semibold text-right">Ranked #1</th>
                        <th className="py-2 px-1 font-semibold text-right">Avg rank</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...stats.share.rows].sort((a, b) => (b.volumeShare ?? -1) - (a.volumeShare ?? -1)).map((r) => (
                        <tr key={r.key} className="border-t border-ink/8">
                          <td className="py-2.5 px-1 font-semibold whitespace-nowrap">
                            {r.label}
                            {r.ours && <span className="ml-2 text-[9px] font-bold tracking-widest rounded-full px-1.5 py-0.5 gold-gradient text-ink align-middle">OURS</span>}
                          </td>
                          <td className="py-2.5 px-1">
                            <div className="flex items-center gap-2">
                              <span className="flex-1 h-2.5 rounded-full bg-mist overflow-hidden">
                                <span className={`block h-full rounded-full ${r.ours ? 'gold-gradient' : 'bg-ink-soft'}`} style={{ width: `${(r.volumeShare || 0) * 100}%` }} />
                              </span>
                              <span className="w-14 text-right tabular-nums font-semibold">{pct(r.volumeShare)}</span>
                            </div>
                          </td>
                          <td className="py-2.5 px-1 text-right tabular-nums">{fmt(r.crates)}</td>
                          <td className="py-2.5 px-1 text-right tabular-nums">{pct(r.sellingIn)}</td>
                          <td className="py-2.5 px-1 text-right tabular-nums">{pct(r.topIn)}</td>
                          <td className="py-2.5 px-1 text-right tabular-nums">{r.avgRank == null ? '–' : r.avgRank.toFixed(1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              <Card
                title={`By ${GROUPS.find((g) => g.key === group).label.toLowerCase()}`}
                right={
                  <div className="inline-flex rounded-full bg-mist p-1">
                    {GROUPS.map((g) => (
                      <button
                        key={g.key}
                        type="button"
                        onClick={() => setGroup(g.key)}
                        className={`px-3 h-8 rounded-full text-xs font-semibold transition-colors ${group === g.key ? 'bg-ink text-paper' : 'text-ink/60 hover:text-ink'}`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                }
              >
                <div className="overflow-x-auto -mx-1 max-h-[480px] overflow-y-auto">
                  <table className="w-full text-sm min-w-[680px]">
                    <thead className="sticky top-0 bg-white">
                      <tr className="text-[11px] uppercase tracking-wider text-gold-dark text-left">
                        <th className="py-2 px-1 font-semibold">{GROUPS.find((g) => g.key === group).label}</th>
                        <th className="py-2 px-1 font-semibold text-right">Surveys</th>
                        <th className="py-2 px-1 font-semibold text-right">Outlets</th>
                        <th className="py-2 px-1 font-semibold text-right">Crates/week</th>
                        <th className="py-2 px-1 font-semibold text-right">{ours().label} share</th>
                        <th className="py-2 px-1 font-semibold text-right">{ours().label} #1</th>
                        <th className="py-2 px-1 font-semibold text-right">POSM</th>
                        <th className="py-2 px-1 font-semibold">Leading brand</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groups.map((g) => (
                        <tr key={g.name} className="border-t border-ink/8">
                          <td className="py-2.5 px-1 font-semibold max-w-[220px] truncate" title={g.name}>{g.name}</td>
                          <td className="py-2.5 px-1 text-right tabular-nums">{fmt(g.surveys)}</td>
                          <td className="py-2.5 px-1 text-right tabular-nums">{fmt(g.outlets)}</td>
                          <td className="py-2.5 px-1 text-right tabular-nums">{fmt(g.crates)}</td>
                          <td className="py-2.5 px-1 text-right tabular-nums font-semibold">{pct(g.ours?.volumeShare)}</td>
                          <td className="py-2.5 px-1 text-right tabular-nums">{pct(g.ours?.topIn)}</td>
                          <td className="py-2.5 px-1 text-right tabular-nums">{pct(g.posm)}</td>
                          <td className="py-2.5 px-1">
                            {g.top ? (
                              <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${g.top.ours ? 'gold-gradient text-ink' : 'bg-ink text-paper'}`}>{g.top.label}</span>
                            ) : (
                              '–'
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              <Card
                title={`${ours().label} visibility`}
                sub={posm.asked ? `${posm.asked} outlets answered` : 'No answers yet'}
                right={
                  <div className="text-right">
                    <p className="font-serif text-3xl text-gold-dark tabular-nums leading-none">{pct(posm.rate)}</p>
                    <p className="text-[11px] uppercase tracking-wider text-ink/55 mt-1">outlets with POSM</p>
                  </div>
                }
              >
                <div className="grid sm:grid-cols-2 gap-x-8 gap-y-2">
                  {[...posm.items].sort((a, b) => b.count - a.count).map((it) => (
                    <div key={it.key} className="flex items-center gap-2 text-sm">
                      <span className="w-28 shrink-0 text-ink/75">{it.label}</span>
                      <span className="flex-1 h-2.5 rounded-full bg-mist overflow-hidden">
                        <span className="block h-full rounded-full gold-gradient" style={{ width: `${(it.rate || 0) * 100}%` }} />
                      </span>
                      <span className="w-12 text-right tabular-nums">{pct(it.rate).replace('.0%', '%')}</span>
                    </div>
                  ))}
                </div>
              </Card>

                {period !== 'all' && (
                  <Card title="Surveys per day">
                    <div className="flex items-end gap-1 h-40 pt-4">
                      {daily.map((d) => (
                        <div key={d.day.toISOString()} className="flex-1 min-w-0 flex flex-col items-center justify-end h-full gap-1" title={`${d.day.toLocaleDateString([], { day: 'numeric', month: 'short' })}: ${d.n}`}>
                          {daily.length <= 14 && <span className="text-[10px] tabular-nums text-ink/60">{d.n || ''}</span>}
                          <span className="w-full rounded-t-md gold-gradient" style={{ height: `${(d.n / maxDay) * 100}%`, minHeight: d.n ? 3 : 0 }} />
                        </div>
                      ))}
                    </div>
                    <div className="flex justify-between text-[11px] text-ink/50 mt-1.5">
                      <span>{daily[0].day.toLocaleDateString([], { day: 'numeric', month: 'short' })}</span>
                      <span>{daily[daily.length - 1].day.toLocaleDateString([], { day: 'numeric', month: 'short' })}</span>
                    </div>
                  </Card>
                )}

              {SECTIONS.map((sec, si) => (
                <QuestionResults key={sec.id} section={sec} n={si + 1} outlets={outlets} />
              ))}
            </>
          )}
        </>
      )}
    </div>
  )
}

const avg = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null)
const one = (v) => (v == null ? '–' : v.toFixed(1))
const OURS_LABEL = 'Habesha'

// Counts of each answer to one question, among outlets that answered it
function optionCounts(outlets, key, options, multi) {
  const asked = outlets.filter((s) => text(s[key]).trim())
  const rows = options.map((o) => {
    const c = asked.filter((s) => (multi ? text(s[key]).split(', ').includes(o) : text(s[key]).trim() === o)).length
    return { label: o, count: c, rate: asked.length ? c / asked.length : null }
  })
  return { asked: asked.length, rows }
}

// Every question of a section, one card each: built-in and added questions alike
function QuestionResults({ section, n, outlets }) {
  const qs = QUESTIONS.filter((q) => q.section === section.id)
  if (!qs.length) return null
  return (
    <section>
      <div className="flex items-baseline justify-between gap-2 mt-2 mb-3 px-1">
        <h2 className="font-serif text-2xl">
          {n}. {section.title}
        </h2>
        <p className="text-xs text-ink/55">Latest survey per outlet</p>
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        {qs.map((q, i) => (
          <QuestionCard key={q.key} q={q} n={i + 1} outlets={outlets} />
        ))}
      </div>
    </section>
  )
}

function QuestionCard({ q, n, outlets }) {
  let body = null
  let base = 0
  let right = null
  if (q.type === 'rank') {
    // Share of outlets ranking each brand first, and how many sell it at all
    const asked = outlets.filter((s) => q.options.some((o) => num(s[q.prefix + code(o)]) != null))
    base = asked.length
    const rows = q.options.map((o) => {
      const k = q.prefix + code(o)
      const first = asked.filter((s) => num(s[k]) === 1).length
      const sold = asked.filter((s) => num(s[k]) != null).length
      return { label: o, rate: base ? first / base : null, extra: `sold in ${pct(base ? sold / base : null).replace('.0%', '%')}`, gold: o === OURS_LABEL, first }
    })
    body = (
      <>
        <p className="text-[11px] uppercase tracking-wider text-gold-dark mb-1.5">Ranked #1</p>
        <Bars rows={rows.sort((a, b) => b.first - a.first)} />
      </>
    )
  } else if (q.type === 'multi' && q.flagPrefix) {
    const asked = outlets.filter((s) => q.options.some((o) => text(s[q.flagPrefix + code(o)]).trim() !== ''))
    base = asked.length
    const rows = q.options.map((o) => {
      const c = asked.filter((s) => num(s[q.flagPrefix + code(o)]) === 1).length
      return { label: o, rate: base ? c / base : null, extra: `${c}`, count: c, gold: true }
    })
    body = <Bars rows={rows.sort((a, b) => b.count - a.count)} wide />
  } else if (q.type === 'single' || q.type === 'multi') {
    const r = optionCounts(outlets, q.key, q.options, q.type === 'multi')
    base = r.asked
    const ticks = <Bars rows={[...r.rows].sort((a, b) => b.count - a.count).map((x) => ({ label: x.label, rate: x.rate, extra: `${x.count}`, gold: x.label === OURS_LABEL || x.label === 'Yes' }))} wide />
    if (q.main) {
      const m = optionCounts(outlets, q.main.key, q.options.filter((o) => o !== q.none))
      body = (
        <div className="space-y-4">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-gold-dark mb-1.5">Matters most</p>
            <Bars rows={[...m.rows].filter((x) => x.count).sort((a, b) => b.count - a.count).map((x) => ({ label: x.label, rate: x.rate, extra: `${x.count}`, gold: true }))} wide />
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wider text-gold-dark mb-1.5">Ticked at all</p>
            {ticks}
          </div>
        </div>
      )
    } else body = ticks
  } else if (q.type === 'pair') {
    const parts = q.parts.map((p) => ({ p, r: optionCounts(outlets, p.key, p.options) }))
    base = parts.length ? parts[0].r.asked : 0
    body = (
      <div className="space-y-4">
        {parts.map(({ p, r }) => (
          <div key={p.key}>
            <p className="text-[11px] uppercase tracking-wider text-gold-dark mb-1.5">{p.label}</p>
            <Bars rows={r.rows.map((x) => ({ label: x.label, rate: x.rate, extra: `${x.count}`, gold: x.label === OURS_LABEL }))} wide={p.options.some((o) => o.length > 12)} />
          </div>
        ))}
      </div>
    )
  } else if (q.type === 'numbers') {
    const per = q.fields.map((f) => {
      const vals = outlets.map((s) => num(s[f.key])).filter((v) => v != null)
      return { ...f, avg: avg(vals), sum: vals.reduce((x, y) => x + y, 0), n: vals.length }
    })
    base = Math.max(0, ...per.map((p) => p.n))
    const max = Math.max(0.0001, ...per.map((p) => p.avg || 0))
    body = (
      <Bars
        rows={per.filter((p) => p.n).map((p) => ({ label: p.label, rate: (p.avg || 0) / max, show: one(p.avg), extra: `avg ${p.unit || q.unit || ''} · ${p.n} outlets`.trim(), gold: p.label === OURS_LABEL }))}
        wide={per.some((p) => p.label.length > 12)}
      />
    )
  } else if (q.type === 'text') {
    const said = outlets.filter((s) => text(s[q.key]).trim()).sort((a, b) => new Date(b.date) - new Date(a.date))
    base = said.length
    right = said.length > 0 && <CopyButton rows={said.map((s) => [text(s[q.key]), text(s.outletName), text(s.outletId), text(s.baName), new Date(s.date).toLocaleDateString()])} head={['Note', 'Outlet', 'Outlet ID', 'BE', 'Date']} />
    body = (
      <ul className="space-y-2.5 max-h-[260px] overflow-y-auto">
        {said.map((s) => (
          <li key={text(s.id)} className="text-sm">
            <p className="font-serif text-[15px] leading-snug">"{text(s[q.key])}"</p>
            <p className="text-[11px] text-ink/45 mt-0.5">{text(s.outletName)} · {text(s.baName)}</p>
          </li>
        ))}
      </ul>
    )
  } else if (q.type === 'rating') {
    const brands = q.perBrand ? brandsOf().map((b) => b.label) : ['']
    const per = q.rows.flatMap(([r, l]) =>
      brands.map((b) => {
        const vals = outlets.map((s) => num(s[`${q.prefix}${r}${code(b)}`])).filter((v) => v != null)
        return { label: b ? `${l} · ${b}` : l, rate: (avg(vals) || 0) / 5, show: one(avg(vals)), extra: `of 5 · ${vals.length}`, n: vals.length, gold: b === OURS_LABEL }
      }),
    ).filter((x) => x.n)
    base = Math.max(0, ...per.map((p) => p.n))
    body = <Bars rows={per} wide />
  }
  return (
    <div className="rounded-2xl bg-white border border-ink/10 p-4 min-w-0">
      <div className="flex items-start gap-3 mb-3">
        <span className="w-7 h-7 shrink-0 rounded-full bg-ink text-gold text-xs font-bold flex items-center justify-center">{n}</span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-snug">{qTitle(q)}</p>
          <p className="text-xs text-ink/50 mt-0.5">{base ? `${base} outlets answered` : 'No answers yet'}</p>
        </div>
        {right}
      </div>
      {base ? body : null}
    </div>
  )
}

function Bars({ rows, wide }) {
  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.label} className={`grid ${wide ? 'grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_72px]' : 'grid-cols-[96px_minmax(0,1fr)_72px]'} gap-3 items-center text-sm`}>
          <span className="text-ink/75 truncate" title={r.label}>{r.label}</span>
          <span className="h-2.5 rounded-full bg-mist overflow-hidden">
            <span className={`block h-full rounded-full ${r.gold ? 'gold-gradient' : 'bg-ink-soft'}`} style={{ width: `${Math.min(1, r.rate || 0) * 100}%` }} />
          </span>
          <span className="text-right tabular-nums">
            <b>{r.show ?? pct(r.rate).replace('.0%', '%')}</b>
            {r.extra && <span className="block text-[10px] text-ink/45 leading-tight">{r.extra}</span>}
          </span>
        </div>
      ))}
    </div>
  )
}

// Tab-separated rows on the clipboard, ready to paste into Excel
function CopyButton({ head, rows }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    const lines = [head.join('\t')].concat(rows.map((r) => r.map((v) => String(v).replace(/[\t\n]+/g, ' ')).join('\t')))
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard blocked */
    }
  }
  return (
    <button type="button" onClick={copy} className="btn-hover shrink-0 h-8 px-3 rounded-full border border-ink/15 text-xs font-semibold hover:border-gold">
      {copied ? 'Copied' : 'Copy for Excel'}
    </button>
  )
}

function Tile({ label, value, gold }) {
  return (
    <div className={`rounded-2xl p-4 border ${gold ? 'bg-ink text-paper border-ink' : 'bg-white border-ink/10'}`}>
      <p className={`font-serif text-2xl tabular-nums ${gold ? 'text-gold' : ''}`}>{value}</p>
      <p className={`text-[11px] uppercase tracking-wider mt-1 ${gold ? 'text-paper/60' : 'text-gold-dark'}`}>{label}</p>
    </div>
  )
}

function Card({ title, sub, right, children }) {
  return (
    <section className="rounded-2xl bg-white border border-ink/10 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="min-w-0">
          <h2 className="font-serif text-xl">{title}</h2>
          {sub && <p className="text-xs text-ink/55 mt-0.5">{sub}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  )
}
