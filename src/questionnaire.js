// BE outlet survey questionnaire. Every answer is saved in its own column of
// the Surveys tab. The built-in columns (rankBGI…, cratesBGI…, posm,
// posmABSPoster…) are listed in ANSWER_KEYS in apps-script/Survey.gs too:
// change both together.
//
// Question types
//   rank     tap the brands in order of sales; one column per brand
//            (`prefix` + brand code) holding 1, 2, 3… and blank when not sold.
//   single   one tap, moves on by itself. `other` opens a text box. `follow`
//            asks extra fields for some answers.
//   multi    tick any; `none` clears the others; `main` asks which matters most.
//            With `flagPrefix` every answer gets its own column: 1 ticked, 0 not.
//   numbers  one number per field, blank = unknown. `fieldsFromRank` makes one
//            box per brand ranked in this outlet (weekly crates).
//   rating   1 to 5 per row; `perBrand` scores each brand ranked here.
//   pair     two single choices on one screen.
//   text     an optional note.
// `q` can be a function of the answers; `title` is the fixed wording in results.

export const OURS = 'Habesha'

// Column code of an answer: "Paper poster" -> "PaperPoster", "BGI" -> "BGI"
export const code = (label) =>
  String(label || '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('')

// Sections of the survey. No intro screen and no skip link: the survey is short.
export const SECTIONS = [
  { id: 'brands', title: 'Brands and volume', short: 'Brands', tab: 'Brands' },
  { id: 'visibility', title: 'Habesha visibility', short: 'Visibility', tab: 'Visibility' },
]

const BRAND_LIST = ['BGI', 'Heineken', 'Dashen', 'Habesha', 'Anbesa', 'Kegna']
const POSM_LIST = ['ABS poster', 'Paper poster', 'Bottle cutout', 'Banner', 'Table cloth', 'LED light', 'Fridge']

// Brands ranked in this outlet, in rank order
export const rankedBrands = (a) => (Array.isArray(a.b_rank) ? a.b_rank : [])
const ranked = (a, brand) => rankedBrands(a).includes(brand)
// Keeps an answer only if the brand it names is ranked here (answers naming no brand stay)
export const brandOk = (a) => (x) => {
  const all = rankQuestion().options || []
  const named = all.find((b) => new RegExp(`\\b${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(x))
  return !named || ranked(a, named)
}
const byBrand = (a, o) => o.filter(brandOk(a))

const BASE = [
  {
    section: 'brands', key: 'b_rank', type: 'rank', prefix: 'rank', q: 'Rank brands by sales', title: 'Brand ranking',
    hint: 'Tap in order of sales. Tap again to take one out.', options: BRAND_LIST, ours: OURS,
  },
  {
    section: 'brands', key: 'b_crates', type: 'numbers', q: 'Weekly crate volume', title: 'Weekly crates',
    hint: 'How many crates of each brand does this outlet sell in a week? Leave blank if unknown.',
    fieldsFromRank: true, prefix: 'crates', unit: 'crates a week', required: false,
    fields: BRAND_LIST.map((b) => ({ key: 'crates' + code(b), label: b, show: (a) => ranked(a, b) })),
    show: (a) => rankedBrands(a).length > 0,
  },
  {
    section: 'visibility', key: 'posm', type: 'single', q: 'Does Habesha have POSM here?', title: 'Habesha POSM',
    hint: 'Look around the outlet, inside and outside.', options: ['Yes', 'No'], yesNo: true,
  },
  {
    section: 'visibility', key: 'v_posmItems', type: 'multi', q: 'Which ones can you see?', title: 'POSM pieces',
    hint: 'Tap all that apply.', options: POSM_LIST, flagPrefix: 'posm', icons: true,
    show: (a) => a.posm === 'Yes',
    // Answered No: every piece is 0; not asked: blank
    zeroIf: (a) => a.posm === 'No',
  },
]

// Wording on screen and in the results
export const qText = (q, a = {}) => (typeof q.q === 'function' ? q.q(a) : q.q)
export const qTitle = (q) => q.title || (typeof q.q === 'function' ? q.q({}) : q.q)

const followKeys = (q) => (q.follow ? q.follow.fields.map((f) => f.key) : [])
const followOn = (q, a) => !!q.follow && !!a[q.key] && (q.follow.when === 'any' || q.follow.when.includes(a[q.key]))
const ratingBrands = (q, a) => (q.brands ? q.brands(a) : [''])
const ratingKeys = (q, brands = ['']) => q.rows.flatMap(([r]) => brands.map((b) => `${q.prefix}${r}${code(b)}`))
// The single ranking question (brands come from its answers)
export const rankQuestion = () => QUESTIONS.find((q) => q.type === 'rank') || BASE[0]
export const brandsOf = () => (rankQuestion().options || []).map((label) => ({ key: code(label), label, ours: label === OURS }))

// Every column a question fills, in sheet order
export const keysOf = (list) => list.flatMap((q) => {
  if (q.type === 'rank') return (q.options || []).map((o) => q.prefix + code(o))
  if (q.type === 'multi' && q.flagPrefix) return (q.options || []).map((o) => q.flagPrefix + code(o))
  if (q.type === 'numbers') return q.fields.map((f) => f.key)
  if (q.type === 'rating') return ratingKeys(q, q.allBrands || (q.perBrand ? (rankQuestion().options || []) : ['']))
  if (q.type === 'pair') return q.parts.map((p) => p.key)
  const keys = [q.key]
  if (q.other) keys.push(q.key + 'Other')
  if (q.main) keys.push(q.main.key)
  return keys.concat(followKeys(q))
})
// The built-in columns. Survey.gs has the same list; questions the admin adds get their own columns after these.
export const ANSWER_KEYS = keysOf(BASE)

/* ---------- questions the admin changes from the app ----------
   Rows come from the Questions tab of the sheet (see src/questions.js):
   { key, section, spec, active }. `spec` describes the question in plain data:

     type        single | multi | numbers | rating | pair | text   (added questions)
     q           wording
     title       short name in the results;  hint  note for the BE
     options     answers (single, multi);  brandFilter  drop brands not sold here
     other       the answer that opens a text box;  otherHint  its placeholder
     follow      { when: 'any' | [answers], fields: [{ key, label, required, tel }] }
     none        the answer that clears the others;  main { key, label }  "which matters most"
     fields      [{ key, label, unit }], unit, max, digits   (numbers)
     rows        [{ id, label }], perBrand   (rating, 1 to 5, per ranked brand)
     parts       [{ key, label, options }]   (pair)
     placeholder (text);  required
     when        { key, values } shown only when that answer is one of the values

   For a built-in question the spec holds only what the admin changed; its
   built-in rules (which brands are ranked) still apply on top.
   Rows keyed _order_<section> hold the question order of that section. */
export const BASE_QUESTIONS = BASE
export let QUESTIONS = BASE
export let CONFIG = []

const str = (v) => (typeof v === 'string' ? v.trim() : '')
const list = (v) => (Array.isArray(v) ? v.map(str).filter(Boolean) : [])

// Rows saved by the first version of the editor (type, q, hint, options, unit, groups, required)
function legacySpec(r) {
  if (r.spec && typeof r.spec === 'object') return r.spec
  if (!/^x_/.test(r.key)) return { ...(r.q ? { q: r.q } : {}), ...(r.hint ? { hint: r.hint } : {}) }
  const base = { q: r.q, hint: r.hint, groups: r.groups, required: !!r.required }
  if (r.type === 'number') return { ...base, type: 'numbers', fields: [{ key: r.key, label: r.unit || 'Number' }] }
  if (r.type === 'single' || r.type === 'multi') return { ...base, type: r.type, options: r.options }
  return { ...base, type: 'text' }
}

// One question from its built-in form (or nothing, for an added one) and the admin's spec
export function buildQuestion(base, spec, key, section) {
  const sp = spec || {}
  const has = (k) => Object.prototype.hasOwnProperty.call(sp, k)
  const q = base ? { ...base } : { key, section, type: sp.type || 'single', custom: true }
  if (base && Object.keys(sp).length) q.edited = true

  if (str(sp.q)) q.q = str(sp.q)
  if (str(sp.title)) q.title = str(sp.title)
  else if (q.custom) q.title = str(sp.q) || 'Question'
  if (has('hint')) q.hint = str(sp.hint) || undefined
  if (has('required')) q.required = !!sp.required
  if (q.custom && !has('required')) q.required = q.type === 'single' || q.type === 'multi' || q.type === 'pair' || q.type === 'rating'

  if (has('options')) q.options = list(sp.options)
  if (has('other')) q.other = str(sp.other) || undefined
  if (has('otherHint')) q.otherHint = str(sp.otherHint) || undefined
  if (has('none')) q.none = str(sp.none) || undefined
  if (has('main')) q.main = sp.main && str(sp.main.key) ? { key: str(sp.main.key), label: str(sp.main.label) || 'Which matters most?' } : undefined
  if (has('follow')) {
    const old = Object.fromEntries(((base && base.follow && base.follow.fields) || []).map((f) => [f.key, f]))
    const fields = ((sp.follow && sp.follow.fields) || []).filter((f) => str(f.key))
    q.follow = fields.length
      ? {
          when: sp.follow.when === 'any' ? 'any' : list(sp.follow.when),
          fields: fields.map((f) => ({ ...(old[f.key] || {}), key: f.key, label: str(f.label) || 'Details', required: !!f.required, inputMode: f.tel ? 'tel' : undefined, placeholder: f.tel ? '09…' : (old[f.key] || {}).placeholder })),
        }
      : undefined
  }
  if (has('fields')) {
    const old = Object.fromEntries(((base && base.fields) || []).map((f) => [f.key, f]))
    q.fields = (sp.fields || []).filter((f) => str(f.key)).map((f) => ({ ...(old[f.key] || {}), key: f.key, label: str(f.label) || 'Number', unit: str(f.unit) || undefined }))
  }
  if (has('unit')) q.unit = str(sp.unit) || undefined
  if (has('max')) q.max = sp.max === '' || sp.max == null ? undefined : Number(sp.max)
  if (has('digits')) q.digits = Number(sp.digits) || undefined
  if (has('rows')) q.rows = (sp.rows || []).filter((r) => str(r.id)).map((r) => [r.id, str(r.label) || 'Row'])
  if (has('parts')) {
    const old = Object.fromEntries(((base && base.parts) || []).map((p) => [p.key, p]))
    q.parts = (sp.parts || []).filter((p) => str(p.key)).map((p) => ({ ...(old[p.key] || {}), key: p.key, label: str(p.label), options: list(p.options) }))
  }
  if (has('placeholder')) q.placeholder = str(sp.placeholder) || undefined

  if (q.custom) {
    if (q.type === 'numbers' && !q.fields) q.fields = []
    if (q.type === 'rating') {
      q.prefix = q.key + '_'
      q.rows = q.rows || []
      q.perBrand = !!sp.perBrand
      q.brands = sp.perBrand ? rankedBrands : () => ['']
      if (!sp.perBrand) q.allBrands = ['']
    }
    if (q.type === 'pair') q.parts = q.parts || []
    if (q.type === 'text' && !q.placeholder) q.placeholder = 'Their exact words'
    if (sp.brandFilter) {
      if (q.type === 'pair') q.parts = q.parts.map((p) => ({ ...p, choices: byBrand }))
      else q.choices = byBrand
    }
  }

  // Who gets it: the built-in rule, then the admin's condition
  const tests = []
  if (base && base.show) tests.push(base.show)
  if (sp.when && str(sp.when.key) && list(sp.when.values).length) {
    const k = sp.when.key, vals = list(sp.when.values)
    tests.push((a) => (Array.isArray(a[k]) ? a[k].some((x) => vals.includes(x)) : vals.includes(a[k])))
  }
  if (q.custom && q.type === 'rating' && sp.perBrand) tests.push((a) => rankedBrands(a).length > 0)
  q.show = tests.length ? (a) => tests.every((t) => t(a)) : undefined
  return q
}

// Every question with the admin's changes, in the admin's order; `off` marks questions turned off
export function mergeQuestions(rows = []) {
  const byKey = {}
  const order = {}
  rows.forEach((r) => {
    if (/^_order_/.test(r.key)) order[r.key.slice(7)] = list((r.spec || {}).order)
    else byKey[r.key] = r
  })
  const all = BASE.map((b) => {
    const r = byKey[b.key]
    if (!r) return b
    const q = buildQuestion(b, legacySpec(r))
    if (r.active === false) q.off = true
    return q
  })
  // Added questions: after the question named in `after` (first editor), else at the end of their section
  rows.filter((r) => /^x_/.test(r.key) && SECTIONS.some((x) => x.id === r.section)).forEach((r) => {
    const q = buildQuestion(null, legacySpec(r), r.key, r.section)
    if (r.active === false) q.off = true
    let at = r.after && r.after !== '^' ? all.findIndex((x) => x.key === r.after && x.section === r.section) + 1 : -1
    if (r.after === '^') at = all.findIndex((x) => x.section === r.section)
    if (at <= 0 && r.after !== '^') {
      const ids = SECTIONS.map((x) => x.id)
      at = all.findIndex((x) => ids.indexOf(x.section) > ids.indexOf(r.section))
      if (at < 0) at = all.length
    }
    all.splice(at, 0, q)
  })
  // Weekly crates: one box per brand of the ranking question, shown when ranked
  const rank = all.find((x) => x.type === 'rank')
  all.forEach((x, i) => {
    if (!x.fieldsFromRank || !rank) return
    all[i] = { ...x, fields: (rank.options || []).map((b) => ({ key: x.prefix + code(b), label: b, show: (a) => ranked(a, b) })) }
  })
  // The admin's order per section; anything not in it keeps its place after the question before it
  return SECTIONS.flatMap((sec) => {
    const items = all.filter((x) => x.section === sec.id)
    const ord = order[sec.id]
    if (!ord || !ord.length) return items
    let last = -1
    const rank = items.map((x, i) => {
      const r = ord.indexOf(x.key)
      if (r > -1) last = r
      return { x, r: r > -1 ? r : last + 0.5 + i / 1000 }
    })
    return rank.sort((p, q) => p.r - q.r).map((p) => p.x)
  })
}

export function applyQuestionConfig(rows) {
  CONFIG = Array.isArray(rows) ? rows : []
  QUESTIONS = mergeQuestions(CONFIG).filter((q) => !q.off)
}

// A readable name for every answer column of these questions, in survey order (for the Excel extract)
export function sheetColumns(list) {
  return list.flatMap((q) => {
    const sec = (SECTIONS.find((x) => x.id === q.section) || {}).tab || ''
    const name = q.title || (typeof q.q === 'function' ? q.q({}) : q.q)
    const label = { [q.key]: name, [q.key + 'Other']: `${name} (in their words)` }
    ;((q.follow && q.follow.fields) || []).forEach((f) => (label[f.key] = `${name}: ${f.label}`))
    if (q.main) label[q.main.key] = `${name}: ${q.main.label}`
    ;(q.fields || []).forEach((f) => (label[f.key] = `${name}: ${f.label}${f.unit || q.unit ? ` (${f.unit || q.unit})` : ''}`))
    ;(q.parts || []).forEach((p) => (label[p.key] = `${name}: ${p.label}`))
    if (q.type === 'rating') {
      const brands = q.allBrands || (q.perBrand ? rankQuestion().options || [] : [''])
      ;(q.rows || []).forEach(([id, l]) => brands.forEach((b) => (label[`${q.prefix}${id}${code(b)}`] = `${name}: ${l}${b ? ` (${b})` : ''}`)))
    }
    if (q.type === 'rank') (q.options || []).forEach((o) => (label[q.prefix + code(o)] = `${name}: ${o} (rank)`))
    if (q.type === 'multi' && q.flagPrefix) (q.options || []).forEach((o) => (label[q.flagPrefix + code(o)] = `${name}: ${o} (1 = seen)`))
    return keysOf([q]).map((k) => ({ key: k, header: `${sec}: ${label[k] || k}` }))
  })
}

// Sheet columns a question needs beyond the built-in ones, and whether they hold numbers
export function extraColumns(q) {
  const num = q.type === 'numbers' || q.type === 'rating' || q.type === 'rank' || !!q.flagPrefix
  return keysOf([q]).filter((k) => !ANSWER_KEYS.includes(k)).map((k) => ({ key: k, number: num && k !== q.key + 'Other' }))
}

export const isShown = (q, a) => !q.show || !!q.show(a)
export const partShown = (p, a) => !p.show || !!p.show(a)
// The answers a BE can pick for this outlet (some drop brands it doesn't sell)
export const choicesOf = (q, a) => (q.choices ? q.choices(a, q.options) : q.options)
// The number boxes shown for this outlet
export const fieldsOf = (q, a) => {
  const list = q.fields.filter((f) => !f.show || f.show(a))
  if (!q.fieldsFromRank) return list
  // Crates boxes in the order the BE ranked the brands
  const order = rankedBrands(a)
  return [...list].sort((x, y) => order.indexOf(x.label) - order.indexOf(y.label))
}
export { ratingBrands, followOn }

// Whether a question has what it needs to move on
export function answered(q, a) {
  const has = (k) => a[k] != null && String(a[k]).trim() !== ''
  // An added question the admin left optional can be passed over
  if (q.required === false && (q.type === 'single' || q.type === 'multi') && !(Array.isArray(a[q.key]) ? a[q.key].length : has(q.key))) return true
  if (q.required === false && q.type === 'pair' && !q.parts.some((p) => has(p.key))) return true
  if (q.required === false && q.type === 'rating') return true
  switch (q.type) {
    case 'rank':
      return rankedBrands(a).length > 0
    case 'single':
      if (!has(q.key)) return false
      if (q.other && a[q.key] === q.other && !has(q.key + 'Other')) return false
      if (followOn(q, a) && q.follow.fields.some((f) => f.required && !has(f.key))) return false
      return true
    case 'multi': {
      const list = Array.isArray(a[q.key]) ? a[q.key] : []
      if (!list.length) return false
      if (q.main && list.filter((x) => x !== q.none).length >= 2 && !list.includes(a[q.main.key])) return false
      return true
    }
    case 'numbers':
      if (q.total) {
        const sum = q.fields.reduce((s, f) => s + (Number(a[f.key]) || 0), 0)
        if (sum > q.total) return false
      }
      if (q.lte && q.lte.some(([x, y]) => has(x) && has(y) && Number(a[x]) > Number(a[y]))) return false
      if (q.required && fieldsOf(q, a).some((f) => !has(f.key))) return false
      return true
    case 'rating':
      return ratingKeys(q, ratingBrands(q, a)).every(has)
    case 'pair':
      return q.parts.every((p) => !partShown(p, a) || has(p.key))
    case 'text':
      return !q.required || has(q.key)
    default:
      return true
  }
}

// Clears answers of questions that are hidden now (after a changed answer),
// number boxes no longer shown, and picks no longer on offer
export function pruneHidden(a) {
  const out = { ...a }
  for (const q of QUESTIONS) {
    if (q.type === 'numbers') q.fields.forEach((f) => { if (f.show && !f.show(out)) delete out[f.key] })
    if (q.type === 'rank' && Array.isArray(out[q.key])) out[q.key] = out[q.key].filter((x) => (q.options || []).includes(x))
    const keep = (item, k) => {
      if (!item.choices || out[k] == null) return
      const ok = item.choices(out, item.options)
      if (Array.isArray(out[k])) out[k] = out[k].filter((x) => ok.includes(x))
      else if (!ok.includes(out[k])) delete out[k]
    }
    keep(q, q.key)
    if (q.type === 'pair') q.parts.forEach((p) => keep(p, p.key))
    if (isShown(q, out)) continue
    delete out[q.key]
    for (const k of keysOf([q])) delete out[k]
    followKeys(q).forEach((k) => delete out[k])
    if (q.main) delete out[q.main.key]
  }
  return out
}

// Answers ready for the sheet: lists joined, numbers as numbers, blanks left out
export function answersForSheet(a, skipped) {
  const out = {}
  const put = (k) => { if (a[k] != null && String(a[k]).trim() !== '') out[k] = String(a[k]).trim() }
  for (const q of QUESTIONS) {
    if (q.type === 'multi' && q.flagPrefix && !skipped.includes(q.section) && !isShown(q, a)) {
      if (q.zeroIf && q.zeroIf(a)) q.options.forEach((o) => (out[q.flagPrefix + code(o)] = 0))
      continue
    }
    if (skipped.includes(q.section) || !isShown(q, a)) continue
    if (q.type === 'rank') {
      rankedBrands(a).forEach((b, i) => (out[q.prefix + code(b)] = i + 1)) // blank = not sold here, never 0
    } else if (q.type === 'multi' && q.flagPrefix) {
      const list = Array.isArray(a[q.key]) ? a[q.key] : []
      q.options.forEach((o) => (out[q.flagPrefix + code(o)] = list.includes(o) ? 1 : 0))
    } else if (q.type === 'multi') {
      const list = Array.isArray(a[q.key]) ? a[q.key] : []
      if (list.length) out[q.key] = list.join(', ')
      if (q.main) {
        const real = list.filter((x) => x !== q.none)
        if (real.length === 1) out[q.main.key] = real[0]
        else if (real.includes(a[q.main.key])) out[q.main.key] = a[q.main.key]
      }
    } else if (q.type === 'numbers' || q.type === 'rating') {
      const keys = q.type === 'numbers' ? fieldsOf(q, a).map((f) => f.key) : ratingKeys(q, ratingBrands(q, a))
      keys.forEach((k) => { if (a[k] !== '' && a[k] != null) out[k] = Number(a[k]) })
      // A box marked zeroWhenHidden counts 0 when hidden (only when the outlet gave any count)
      if (q.type === 'numbers' && keys.some((k) => a[k] !== '' && a[k] != null)) q.fields.forEach((f) => { if (f.zeroWhenHidden && !keys.includes(f.key)) out[f.key] = 0 })
    } else if (q.type === 'pair') {
      q.parts.forEach((p) => partShown(p, a) && put(p.key))
    } else if (q.type === 'text') {
      put(q.key)
    } else {
      put(q.key)
      if (q.other && a[q.key] === q.other) put(q.key + 'Other')
      if (followOn(q, a)) followKeys(q).forEach(put)
    }
  }
  return out
}
