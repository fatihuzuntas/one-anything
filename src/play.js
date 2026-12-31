import { setTimeout as sleep } from 'node:timers/promises'
import { UsageError } from './cli.js'
import { loginSteps, parseStep } from './config.js'
import { capture, clean, clearEvents, isPassword, prepare, settle, targets, visiblePassword } from './capture.js'

const CLICKS = { hover: 0, click: 1, 'double-click': 2 }
const TYPEABLE = ['textbox', 'searchbox', 'combobox', 'spinbutton']
const SELECTABLE = ['combobox', 'listbox']
const KEYS = {
  Enter: [13, 'Enter', '\r'], Tab: [9, 'Tab'], Escape: [27, 'Escape'], Backspace: [8, 'Backspace'], Delete: [46, 'Delete'],
  Space: [32, 'Space', ' ', ' '], ArrowUp: [38, 'ArrowUp'], ArrowDown: [40, 'ArrowDown'], ArrowLeft: [37, 'ArrowLeft'],
  ArrowRight: [39, 'ArrowRight'], Home: [36, 'Home'], End: [35, 'End'], PageUp: [33, 'PageUp'], PageDown: [34, 'PageDown'],
}

export const size = (v) => `${v.width}x${v.height}`

/** Every route and flow, at every viewport and scheme. --only keeps one route or flow. */
export function plan(config, only) {
  const sources = [
    ...config.routes.map((route) => ({ source: route, kind: 'route', steps: [parseStep(`open ${route}`)] })),
    ...Object.entries(config.flows).map(([name, steps]) => ({ source: name, kind: 'flow', steps: steps.map(parseStep) })),
  ]
  const picked = only === undefined ? sources : sources.filter((s) => s.source === only)
  if (!picked.length) throw new UsageError(`--only ${JSON.stringify(only)} is not a route or flow in one-anything.json. Choose one of: ${sources.map((s) => s.source).join(', ')}`)
  return picked.flatMap((s) => config.viewports.flatMap((viewport) => config.schemes.map((scheme) => ({ ...s, viewport, scheme }))))
}

async function find(page, target, kind) {
  const nodes = await targets(page, target.role)
  const fits = (n) => {
    if (target.role) return n.role === target.role
    if (kind === 'type') return TYPEABLE.includes(n.role)
    if (kind === 'select') return SELECTABLE.includes(n.role)
    return true
  }
  let hits = nodes.filter((n) => fits(n) && n.name === target.name)
  if (!hits.length) hits = nodes.filter((n) => fits(n) && n.name.toLowerCase() === target.name.toLowerCase())
  if (hits.length === 1 && hits[0].id) return hits[0].id
  const names = [...new Set(nodes.filter(fits).map((n) => `${n.role} "${n.name}"`))].slice(0, 30)
  const kindName = kind === 'type' ? 'field' : kind === 'select' ? 'select' : 'control'
  const what = `${target.role ?? kindName} named "${target.name}"`
  throw new Error(`${hits.length ? 'More than one' : 'No'} ${what}. On screen: ${names.join(', ') || 'none'}`)
}

// Runs in the page on the target, with the element the browser's hit test found.
// Returns '' when the pointer reaches the target, otherwise what covers it.
function reaches(hit) {
  const target = this.nodeType === 3 ? this.parentElement : this
  for (let n = hit; n; n = n.parentNode ?? n.host ?? null) if (n === target) return ''
  const label = hit.closest?.('label')
  if (label && (label.control === target || label.contains(target))) return ''
  if (target.labels && [...target.labels].some((l) => l.contains(hit))) return ''
  if (target.tagName === 'LABEL' && target.control && (target.control === hit || target.control.contains(hit))) return ''
  const el = hit.nodeType === 1 ? hit : hit.parentElement
  const text = (el.getAttribute('aria-label') || el.innerText || '').replace(/\s+/g, ' ').trim()
  const tag = `<${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${[...el.classList].map((c) => `.${c}`).join('')}>`
  return { tag, text }
}

async function pointAt(page, backendNodeId, name) {
  await page.send('DOM.scrollIntoViewIfNeeded', { backendNodeId })
  const { quads } = await page.send('DOM.getContentQuads', { backendNodeId })
  if (!quads.length) throw new Error(`"${name}" has no size on screen, so the pointer cannot reach it`)
  const q = quads[0]
  const at = { x: Math.round((q[0] + q[2] + q[4] + q[6]) / 4), y: Math.round((q[1] + q[3] + q[5] + q[7]) / 4) }
  // The browser's own hit test: it skips pointer-events: none, as a real pointer does.
  let hit
  try {
    hit = await page.send('DOM.getNodeForLocation', { ...at, includeUserAgentShadowDOM: false, ignorePointerEventsNone: false })
  } catch {
    throw new Error(`"${name}" is outside the visible page, so the pointer cannot reach it`)
  }
  if (hit.backendNodeId !== backendNodeId) {
    let cover
    try {
      const object = async (id) => (await page.send('DOM.resolveNode', { backendNodeId: id })).object.objectId
      const r = await page.send('Runtime.callFunctionOn', {
        objectId: await object(backendNodeId), functionDeclaration: reaches.toString(), arguments: [{ objectId: await object(hit.backendNodeId) }], returnByValue: true,
      })
      cover = r.result?.value
    } catch {
      cover = { tag: 'something the browser could not name', text: '' }
    }
    if (cover) throw Object.assign(new Error('Covered target'), { cover: { name, ...cover } })
  }
  return at
}

// Runs in the page on a <select>. Picks the option as a person would; returns '' or why that is not possible.
function choose(name) {
  if (this.tagName !== 'SELECT') return 'is not a <select>. Use click steps for a list the app draws itself'
  if (this.matches(':disabled')) return 'is disabled'
  const label = (o) => (o.label || o.text).trim()
  const options = [...this.options]
  const hit = options.find((o) => label(o) === name) ?? options.find((o) => label(o).toLowerCase() === name.toLowerCase()) ?? options.find((o) => o.value === name)
  if (!hit) return `has no option "${name}". Options: ${options.map(label).join(', ') || 'none'}`
  if (hit.matches(':disabled')) return `has the option "${name}", but it is disabled`
  this.focus()
  if (hit.selected && this.selectedOptions.length === 1) return ''
  for (const o of options) o.selected = o === hit
  this.dispatchEvent(new Event('input', { bubbles: true }))
  this.dispatchEvent(new Event('change', { bubbles: true }))
  return ''
}

async function act(page, t, step, base, job) {
  if (step.kind === 'open') {
    t.loaded = false
    const r = await page.send('Page.navigate', { url: new URL(step.path, base).href })
    if (r.errorText) { t.loaded = true; throw new Error(`Could not open ${step.path}: ${r.errorText}`) }
  } else if (step.kind === 'scroll') {
    const backendNodeId = await find(page, step.target, 'scroll')
    await page.send('DOM.scrollIntoViewIfNeeded', { backendNodeId })
  } else if (step.kind in CLICKS) {
    const at = await pointAt(page, await find(page, step.target, 'click'), step.target.name)
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at })
    for (let clickCount = 1; clickCount <= CLICKS[step.kind]; clickCount++) {
      await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at, button: 'left', buttons: 1, clickCount })
      await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at, button: 'left', buttons: 0, clickCount })
    }
  } else if (step.kind === 'type') {
    const backendNodeId = await find(page, step.target, 'type')
    // While recording, a password field makes the typed text secret; a check uses the recording's choice.
    if (!job.secrets && (await isPassword(page, backendNodeId))) job.found.push(job.index)
    await page.send('DOM.focus', { backendNodeId })
    await page.send('Input.insertText', { text: step.value })
  } else if (step.kind === 'press') {
    const [code, name, text, key] = KEYS[step.key] ?? [step.key.toUpperCase().charCodeAt(0), '', step.key]
    const base = { windowsVirtualKeyCode: code, key: key ?? (name || step.key), code: name }
    await page.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', text, ...base })
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
  } else if (step.kind === 'select') {
    const name = step.target.name
    const backendNodeId = await find(page, step.target, 'select')
    await pointAt(page, backendNodeId, name) // the list opens in the browser's own window, so only check that it can be reached
    const { object } = await page.send('DOM.resolveNode', { backendNodeId })
    const { result } = await page.send('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: choose.toString(), arguments: [{ value: step.option }], returnByValue: true })
    if (result.value) throw new Error(`"${name}" ${result.value}`)
  } else if (step.kind === 'wait') {
    await sleep(step.ms)
  }
}

export const SECRET = '(secret)'

/** The step as shown in `where`: text typed into a password field is masked. */
export const shown = (step, secret) => (secret ? `${step.text.slice(0, step.text.indexOf(' = ') + 3)}${SECRET}` : step.text)

// Decode a layer for matching only. Map its boundaries back to the original string
// so the surrounding text keeps its spelling, even for JSON inside a URL.
function decode({ text, offsets }, pattern, read) {
  if (!pattern.test(text)) return
  pattern.lastIndex = 0
  const map = new Uint32Array(text.length + 1)
  let from = 0
  let to = 0
  const copy = (end) => {
    for (; from < end; from++) map[to++] = offsets ? offsets[from] : from
  }
  const decoded = text.replace(pattern, (part, at) => {
    const value = read(part)
    copy(at)
    for (let i = 0; i < value.length; i++) map[to++] = offsets ? offsets[at] : at
    from += part.length
    return value
  })
  copy(text.length + 1)
  return { text: decoded, offsets: map }
}

const urlEscape = /%[c-f][\da-f](?:%[89ab][\da-f]){1,3}|%[\da-f]{2}/gi
function urlChar(s) {
  try { return decodeURIComponent(s) } catch { return s }
}

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const jsonEscape = /\\(?:["\\/]|u[\da-f]{4})/gi
const htmlEscape = /&(?:amp|lt|gt|quot|apos|nbsp|#(?:\d+|x[\da-f]+));/gi
function unescapeChar(s) {
  if (s[0] === '\\') return s.length === 2 ? s[1] : String.fromCharCode(parseInt(s.slice(2), 16))
  const key = s.slice(1, -1).toLowerCase()
  if (key[0] !== '#') return entities[key]
  const code = key[1] === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1))
  return code <= 0x10ffff ? String.fromCodePoint(code) : s
}

// Keep offsets unchanged when folding dotted I. A form can write a space as "+".
const fold = (s) => s.replace(/\u0130/g, 'i').replace(/[^\S ]/g, ' ').toLowerCase()

function redact(text, values) {
  const hits = []
  const find = ({ text, offsets }) => {
    const lower = fold(text)
    for (const { needle, label } of values) {
      for (let i = lower.indexOf(needle); i >= 0; i = lower.indexOf(needle, i + 1)) {
        const end = i + needle.length
        hits.push({ start: offsets ? offsets[i] : i, end: offsets ? offsets[end] : end, label })
      }
    }
  }
  const search = (source) => {
    find(source)
    for (const pattern of [htmlEscape, jsonEscape]) {
      const plain = decode(source, pattern, unescapeChar)
      if (plain) find(plain)
    }
  }
  let source = { text }
  search(source)
  // Remove repeated escaping in one pass unless a value itself contains an escape.
  if (text.includes('%25') && !values.some((v) => /%[\da-f]{2}/i.test(v.needle))) {
    source = decode(source, /%(?:25)+(?=[\da-f]{2})/gi, () => '%') ?? source
  }
  while (source.text.includes('%')) {
    const next = decode(source, urlEscape, urlChar)
    if (!next || next.text.length === source.text.length) break
    search(next)
    source = next
  }
  if (!hits.length) return text

  // A shorter value can start first and overlap a longer one. Hide their union.
  hits.sort((a, b) => a.start - b.start || b.end - a.end)
  let out = ''
  let next = 0
  for (const { start, end, label } of hits) {
    if (start >= next) out += text.slice(next, start) + label
    next = Math.max(next, end)
  }
  return out + text.slice(next)
}

/** Replace secrets in every string, without matching inside a replacement. */
export function mask(value, secrets, login = []) {
  const all = [...login.filter((s) => s.kind === 'type'), ...secrets.map((value) => ({ value }))]
  if (!all.length) return value
  const values = all.flatMap(({ value, name }) => {
    const forms = new Set([value, clean(value), value.toLowerCase(), value.toUpperCase()].map(fold))
    for (const s of forms) if (s.includes(' ')) forms.add(s.replaceAll(' ', '+'))
    return [...forms].filter(Boolean).map((needle) => ({ needle, label: name ? '<$' + name + '>' : SECRET }))
  })
  const go = (v) => {
    if (typeof v === 'string') return redact(v, values)
    if (Array.isArray(v)) return v.map(go)
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, go(x)]))
    return v
  }
  return go(value)
}

// A cut through an echoed value would leave a fragment that mask cannot recognise.
function stepError(error) {
  if (typeof error === 'string') return clean(error)
  const { name, tag, text } = error
  const label = clean(text).slice(0, 40)
  return clean(`"${name}" is covered by ${tag}${label ? ` "${label}"` : ''}, so the pointer cannot reach it`)
}

function loginError(job, index, reason) {
  const app = job.secrets ? 'port' : 'original'
  return new UsageError(`Login failed on the ${app} at step ${index + 1} (${job.login[index].kind}). ${reason}`)
}

async function signIn(page, t, job, base) {
  for (const [i, step] of job.login.entries()) {
    try {
      await act(page, t, step, base, { secrets: [] })
      await settle(page, t)
      if (t.status >= 400) throw new Error(`The page returned HTTP ${t.status}.`)
      if (i === job.login.length - 1 && await visiblePassword(page)) {
        throw new Error('A password field is still visible. Check the account and login steps.')
      }
      clearEvents(t)
    } catch (e) {
      throw loginError(job, i, stepError(mask(e.cover ?? e.message, [], job.login)))
    }
  }
}

async function backAtLogin(page, path, login, requested, base) {
  if (!path?.startsWith('/')) return false
  const start = new URL(login, base)
  const route = (url) => {
    const hash = url.hash.slice(1).split('?')[0]
    return (hash.startsWith('/') || (start.hash && hash) ? hash : url.pathname).replace(/\/$/, '')
  }
  // A path can itself begin with "//". Keep it on the app's origin.
  if (route(new URL(start.origin + path)) !== route(start)) return false
  return route(new URL(requested, base)) !== route(start) || await visiblePassword(page)
}

async function runJob(browser, job, base, clock, env) {
  const page = await browser.newPage()
  env.browser ||= page.browser ?? ''
  const origin = new URL(base).origin
  const screens = []
  const state = { secrets: job.secrets, found: [] }
  try {
    const t = await prepare(page, { clock, viewport: job.viewport, scheme: job.scheme, origin })
    if (job.login.length) await signIn(page, t, job, base)
    for (const [i, step] of job.steps.entries()) {
      let error = ''
      try { await act(page, t, step, base, { ...state, index: i }) } catch (e) { error = e.cover ?? e.message }
      const secret = job.secrets ? job.secrets.includes(i) : state.found.includes(i)
      const settled = await settle(page, t)
      let shot
      try { shot = await capture(page, t, origin, !job.login.length) } catch (e) { shot = { capture: {}, png: null }; error ||= `Could not capture the screen: ${clean(e.message)}` }
      Object.assign(shot.capture, { step: error, settled: settled ? 'yes' : 'no' })
      if (!i && job.login.length && await backAtLogin(page, shot.capture.path, job.login[0].path, step.path, base)) {
        throw loginError(job, job.login.length - 1, 'The app sent the browser back to login. Check the account and login steps.')
      }
      const where = job.kind === 'route' ? job.source : `${job.source} › ${i + 1}. ${shown(step, secret)}`
      screens.push({ source: job.source, where, viewport: size(job.viewport), scheme: job.scheme, ...shot })
      if (error) break
    }
  } finally {
    await page.close()
  }
  for (const step of state.found) if (!env.secrets.some((s) => s.source === job.source && s.step === step)) env.secrets.push({ source: job.source, step })
  return screens
}

// A differently styled button could just be Delete. A mark moving between the same
// buttons is evidence of a choice. A port can restyle a recorded choice even in --only.
export function finishMarks(screens, recorded = []) {
  const first = new Map()
  const moving = new Set()
  const expected = new Set(recorded.flatMap((s) => s.capture.marks))
  const key = (s, group) => `${s.viewport}\n${s.scheme}\n${group}`
  for (const s of screens) {
    for (const { group, line } of s.capture.marks ?? []) {
      if (!group) continue
      const id = key(s, group)
      const seen = first.get(id)
      if (!seen) first.set(id, { where: s.where, line })
      else if (seen.where !== s.where && seen.line !== line) moving.add(id)
    }
  }
  for (const s of screens) {
    const keep = (m) => !m.group || moving.has(key(s, m.group)) || expected.has(m.line)
    s.capture.marks = (s.capture.marks ?? []).filter(keep).map((m) => m.line)
  }
}

/**
 * Play the plan against one app. Each route or flow runs in its own browser context.
 * `secrets` ({source, step} from a recording) fixes which typed text is masked; without it,
 * text typed into a password field is. `env` gets the browser and the secrets found.
 */
export async function play(browser, config, base, { only, concurrency = 6, secrets, recorded, env = {}, login = loginSteps(config) } = {}) {
  env.browser ??= ''
  env.secrets ??= []
  const jobs = plan(config, only).map((job) => ({
    ...job, login, secrets: secrets && secrets.filter((s) => s.source === job.source).map((s) => s.step),
  }))
  const results = new Array(jobs.length)
  // Longest flows first, so one long flow does not start last; results keep the plan's order.
  const queue = jobs.map((job, i) => i).sort((a, b) => jobs[b].steps.length - jobs[a].steps.length || a - b)
  let next = 0
  const worker = async () => {
    while (next < queue.length) {
      const i = queue[next++]
      results[i] = await runJob(browser, jobs[i], base, config.clock, env)
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker))
  } finally {
    next = queue.length
  }
  env.secrets.sort((a, b) => a.source.localeCompare(b.source) || a.step - b.step)
  // A field that is a password at one viewport or scheme makes that step secret at all of them.
  const chosen = secrets ?? env.secrets
  jobs.forEach((job, j) => {
    const steps = chosen.filter((s) => s.source === job.source).map((s) => s.step)
    const values = steps.map((k) => job.steps[k]?.value).filter((v) => v?.trim())
    results[j].forEach((screen, k) => {
      if (job.kind === 'flow') screen.where = `${job.source} › ${k + 1}. ${shown(job.steps[k], steps.includes(k))}`
      const c = mask(screen.capture, values, login)
      c.step = stepError(c.step)
      const firstLine = (s) => clean(s.split('\n', 1)[0])
      for (const key of ['errors', 'console']) if (c[key]) c[key] = [...new Set(c[key].map(firstLine))]
      if (c.dialogs) c.dialogs = c.dialogs.map(firstLine)
      screen.capture = c
    })
  })
  const screens = results.flat()
  finishMarks(screens, recorded)
  return screens
}
