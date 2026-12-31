import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { UsageError } from './cli.js'

const FILE = 'one-anything.json'
const KEYS = ['original', 'port', 'routes', 'viewports', 'schemes', 'flows', 'login', 'clock', 'accept']
const KEYS_NAMES = ['Enter', 'Tab', 'Escape', 'Backspace', 'Delete', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']

const fail = (text) => { throw new UsageError(`${FILE}: ${text}`) }
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

function only(obj, keys, where) {
  if (!isObject(obj)) fail(`${where} must be an object.`)
  for (const key of Object.keys(obj)) if (!keys.includes(key)) fail(`unknown key "${key}" in ${where}. Known keys: ${keys.join(', ')}.`)
}

/** Keep the origin of an http(s) URL; the app must be served at its root. */
export function origin(value, name) {
  const bad = (text) => { if (name.startsWith('--')) throw new UsageError(`${name} ${text}`); fail(`"${name}" ${text}`) }
  let url
  try { url = new URL(value) } catch { bad(`must be a URL like http://localhost:3000, not ${JSON.stringify(value)}.`) }
  if (!/^https?:$/.test(url.protocol)) bad('must start with http:// or https://.')
  return url.origin
}

function path(value, where) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) fail(`${where} must be a path starting with one "/", not ${JSON.stringify(value)}.`)
  return value
}

function target(text) {
  const quoted = text.match(/^(?:([a-z]+)\s+)?"([^"]+)"$/)
  if (quoted) return { role: quoted[1] ?? null, name: quoted[2] }
  if (!text || text.includes('"')) throw new Error(`write the target as a name, "name" or role "name", not ${JSON.stringify(text)}`)
  return { role: null, name: text }
}

/** One flow step as written in the config. Throws with what is wrong. */
export function parseStep(text) {
  if (typeof text !== 'string') throw new Error('a step must be a string')
  // Spaces at the end belong to the text a "type" step types.
  const [, verb, typed = ''] = text.trimStart().match(/^(\S+)\s*(.*)$/) ?? []
  const rest = typed.trim()
  if (verb === 'open') return { kind: 'open', text, path: path(rest, `"${text}"`) }
  if (['click', 'double-click', 'hover', 'scroll'].includes(verb)) return { kind: verb, text, target: target(rest) }
  if (verb === 'type') {
    const at = typed.indexOf(' = ')
    if (at < 1) throw new Error(`write "type <field> = <text>", not ${JSON.stringify(text)}`)
    return { kind: 'type', text, target: target(typed.slice(0, at).trim()), value: typed.slice(at + 3) }
  }
  if (verb === 'press') {
    if (!KEYS_NAMES.includes(rest) && [...rest].length !== 1) throw new Error(`press one key: ${KEYS_NAMES.join(', ')} or a single character`)
    return { kind: 'press', text, key: rest }
  }
  if (verb === 'select') {
    const at = typed.indexOf(' = ')
    if (at < 1) throw new Error(`write "select <field> = <option>", not ${JSON.stringify(text)}`)
    return { kind: 'select', text, target: target(typed.slice(0, at).trim()), option: typed.slice(at + 3) }
  }
  if (verb === 'wait') {
    const m = rest.match(/^(\d+(?:\.\d+)?)(ms|s)$/)
    const ms = m ? Number(m[1]) * (m[2] === 's' ? 1000 : 1) : NaN
    if (!(ms >= 0 && ms <= 30_000)) throw new Error('write "wait 500ms" or "wait 2s", at most 30 s')
    return { kind: 'wait', text, ms }
  }
  throw new Error(`unknown step ${JSON.stringify(text)}. Steps: open, click, double-click, hover, scroll, type, press, select, wait`)
}

/** Check a parsed config strictly and fill in defaults. */
export function validate(raw) {
  only(raw, KEYS, 'the top level')
  const config = { original: null, port: null, accept: [] }
  for (const name of ['original', 'port']) if (raw[name] !== undefined) config[name] = origin(raw[name], name)

  if (raw.routes !== undefined && !Array.isArray(raw.routes)) fail('"routes" must be a list of paths.')
  config.routes = (raw.routes ?? (raw.flows ? [] : ['/'])).map((r, i) => path(r, `routes[${i}]`))
  if (new Set(config.routes).size !== config.routes.length) fail('"routes" lists a path twice.')

  const viewports = raw.viewports ?? [{ width: 390, height: 844 }, { width: 1024, height: 768 }]
  if (!Array.isArray(viewports) || !viewports.length) fail('"viewports" must be a non-empty list.')
  config.viewports = viewports.map((v, i) => {
    only(v, ['width', 'height'], `viewports[${i}]`)
    for (const side of ['width', 'height']) if (!Number.isInteger(v[side]) || v[side] < 200 || v[side] > 4000) fail(`viewports[${i}].${side} must be a whole number from 200 to 4000.`)
    return { width: v.width, height: v.height }
  })

  config.schemes = raw.schemes ?? ['light']
  if (!Array.isArray(config.schemes) || !config.schemes.length || config.schemes.some((s) => s !== 'light' && s !== 'dark') || new Set(config.schemes).size !== config.schemes.length) {
    fail('"schemes" must list "light", "dark" or both.')
  }

  if (raw.login !== undefined) {
    if (!Array.isArray(raw.login) || !raw.login.length) fail('"login" must be a non-empty list of steps.')
    config.login = raw.login.map((text, i) => {
      // Parser errors can quote a literal password. Never echo a bad login step.
      let step
      try { step = parseStep(text) } catch {
        fail(`login step ${i + 1} is invalid. Use a flow step such as "type Password = $APP_PASSWORD".`)
      }
      if (!i && step.kind !== 'open') fail('"login" must start with "open /path".')
      if (step.kind === 'type' && !/^\$[A-Za-z_][A-Za-z0-9_]*$/.test(step.value)) {
        fail(`login step ${i + 1}: use an environment variable like $APP_PASSWORD for the whole typed value.`)
      }
      return text
    })
  }

  config.flows = {}
  if (raw.flows !== undefined) {
    if (!isObject(raw.flows)) fail('"flows" must map a flow name to its steps.')
    for (const [name, steps] of Object.entries(raw.flows)) {
      if (!name.trim() || config.routes.includes(name)) fail(`flow name ${JSON.stringify(name)} must be non-empty and not a route.`)
      if (!Array.isArray(steps) || !steps.length) fail(`flow "${name}" must be a non-empty list of steps.`)
      steps.forEach((step, i) => { try { parseStep(step) } catch (e) { fail(`flow "${name}" step ${i + 1}: ${e.message}.`) } })
      if (!String(steps[0]).startsWith('open ')) fail(`flow "${name}" must start with "open /path".`)
      config.flows[name] = [...steps]
    }
  }

  config.clock = raw.clock ?? '2026-01-01T00:00:00Z'
  if (typeof config.clock !== 'string' || Number.isNaN(Date.parse(config.clock))) fail('"clock" must be a date like "2026-01-15T09:00:00Z".')

  if (raw.accept !== undefined && !Array.isArray(raw.accept)) fail('"accept" must be a list.')
  config.accept = (raw.accept ?? []).map((a, i) => {
    only(a, ['where', 'what', 'was', 'now', 'why'], `accept[${i}]`)
    for (const key of ['where', 'what', 'why']) if (typeof a[key] !== 'string' || !a[key].trim()) fail(`accept[${i}].${key} must be a non-empty string.`)
    for (const key of ['was', 'now']) if (typeof a[key] !== 'string' && a[key] !== null) fail(`accept[${i}].${key} must be a string or null.`)
    return { where: a.where, what: a.what, was: a.was, now: a.now, why: a.why }
  })
  return config
}

// Keep resolved values out of the config: the recording locks the variable names.
export function loginSteps(config) {
  return (config.login ?? []).map((text) => {
    const step = parseStep(text)
    if (step.kind !== 'type') return step
    const name = step.value.slice(1)
    const value = Object.hasOwn(process.env, name) && process.env[name]
    if (!value) fail(`Set the environment variable ${name} for login before running this command.`)
    if ([...value.trim()].length < 4 || /[\x00-\x1f\x7f-\x9f]/.test(value)) fail(`Use a single line of at least 4 characters for ${name}.`)
    return { ...step, name, value }
  })
}

function jsonLocation(text, error) {
  // V8 sometimes quotes the input instead of giving a position. Find the
  // shortest prefix with a bad token, without printing any of it.
  const where = error.message.match(/ at position \d+(?: \(line \d+ column \d+\))?$/)
  if (where) return where[0]
  let lo = 0
  let hi = text.length
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    try { JSON.parse(text.slice(0, mid + 1)) } catch (e) {
      if (e.message.endsWith('is not valid JSON')) { hi = mid; continue }
    }
    lo = mid + 1
  }
  return ` at position ${lo}`
}

export function loadConfig(dir) {
  const file = join(dir, FILE)
  let text
  try { text = readFileSync(file, 'utf8') } catch { throw new UsageError(`No ${FILE} in ${dir}. Create one; see docs/how-it-works.md.`) }
  let raw
  try { raw = JSON.parse(text) } catch (e) {
    fail(`not valid JSON${jsonLocation(text, e)}. Check the quotes and commas.`)
  }
  return validate(raw)
}

/** Options shared by record and check. */
export function parseOptions(argv) {
  const { values } = parseArgs({
    args: argv,
    options: { dir: { type: 'string', short: 'C' }, url: { type: 'string' }, only: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
  })
  return { dir: resolve(values.dir ?? '.'), url: values.url === undefined ? undefined : origin(values.url, '--url'), only: values.only, help: values.help }
}
