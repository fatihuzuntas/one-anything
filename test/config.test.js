import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { UsageError } from '../src/cli.js'
import { loadConfig, parseOptions, parseStep, validate } from '../src/config.js'

const throwsUsage = (fn, pattern) => assert.throws(fn, (e) => e instanceof UsageError && pattern.test(e.message))

test('defaults fill in what is left out', () => {
  const c = validate({ original: 'http://localhost:3000/some/path' })
  assert.equal(c.original, 'http://localhost:3000')
  assert.deepEqual(c.routes, ['/'])
  assert.deepEqual(c.schemes, ['light'])
  assert.equal(c.viewports.length, 2)
  assert.deepEqual(c.accept, [])
})

test('an unknown key is rejected with its name, also inside entries', () => {
  throwsUsage(() => validate({ routes: ['/'], rotues: ['/x'] }), /unknown key "rotues"/)
  throwsUsage(() => validate({ viewports: [{ width: 390, height: 844, dpr: 2 }] }), /unknown key "dpr" in viewports\[0\]/)
  throwsUsage(() => validate({ accept: [{ where: '/', what: 'title', was: 'a', now: 'b', why: 'c', extra: 1 }] }), /unknown key "extra"/)
})

test('bad values say what to write instead', () => {
  throwsUsage(() => validate({ original: 'localhost:3000' }), /http:\/\//)
  throwsUsage(() => validate({ routes: ['about'] }), /starting with one "\/"/)
  throwsUsage(() => validate({ routes: ['//evil.example'] }), /starting with one "\/"/)
  throwsUsage(() => validate({ routes: ['/', '/'] }), /twice/)
  throwsUsage(() => validate({ schemes: ['sepia'] }), /light/)
  throwsUsage(() => validate({ clock: 'soon' }), /clock/)
  throwsUsage(() => validate({ flows: { f: ['click Add'] } }), /must start with "open/)
  throwsUsage(() => validate({ flows: { f: ['open /', 'jump'] } }), /flow "f" step 2: unknown step/)
  throwsUsage(() => validate({ accept: [{ where: '/', what: 'title', was: 'a', now: 'b' }] }), /why/)
})

test('steps parse into what play needs', () => {
  assert.deepEqual(parseStep('click Add').target, { role: null, name: 'Add' })
  assert.deepEqual(parseStep('click button "Add"').target, { role: 'button', name: 'Add' })
  const typed = parseStep('type New todo = Buy milk = now')
  assert.deepEqual(typed.target, { role: null, name: 'New todo' })
  assert.equal(typed.value, 'Buy milk = now')
  assert.equal(parseStep('wait 2s').ms, 2000)
  assert.equal(parseStep('wait 500ms').ms, 500)
  assert.equal(parseStep('press Enter').key, 'Enter')
  assert.throws(() => parseStep('press Hyper'), /press one key/)
  assert.throws(() => parseStep('wait forever'), /wait 500ms/)
})

test('select step parses target and option', () => {
  const step = parseStep('select Size = L')
  assert.deepEqual(step, { kind: 'select', text: 'select Size = L', target: { role: null, name: 'Size' }, option: 'L' })
  const role = parseStep('select combobox "Size" = Large size')
  assert.deepEqual(role.target, { role: 'combobox', name: 'Size' })
  assert.equal(role.option, 'Large size')
  assert.throws(() => parseStep('select Size'), /write "select <field> = <option>"/)
})

test('scroll step parses a named target', () => {
  assert.deepEqual(parseStep('scroll button "Next item"'), {
    kind: 'scroll', text: 'scroll button "Next item"', target: { role: 'button', name: 'Next item' },
  })
  assert.throws(() => parseStep('scroll'), /target/)
})

test('loadConfig reads one-anything.json and explains a missing or broken file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'one-anything-config-'))
  try {
    throwsUsage(() => loadConfig(dir), /No one-anything.json/)
    writeFileSync(join(dir, 'one-anything.json'), '{ nope')
    throwsUsage(() => loadConfig(dir), /not valid JSON at position 2/)
    writeFileSync(join(dir, 'one-anything.json'), '{\n  "login": ["literal-secret",]}')
    assert.throws(() => loadConfig(dir), (e) => e instanceof UsageError &&
      /position 31\b/.test(e.message) && !e.message.includes('literal-secret'))
    writeFileSync(join(dir, 'one-anything.json'), JSON.stringify({ original: 'http://localhost:3000', routes: ['/about'] }))
    assert.deepEqual(loadConfig(dir).routes, ['/about'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('options: -C, --url and --only', () => {
  const o = parseOptions(['-C', '/tmp/x', '--url', 'http://127.0.0.1:9/', '--only', '/about'])
  assert.equal(o.dir, '/tmp/x')
  assert.equal(o.url, 'http://127.0.0.1:9')
  assert.equal(o.only, '/about')
})

test('type keeps the spaces it is given, and double-click takes a target like click', () => {
  assert.equal(parseStep('type New todo =   Buy milk  ').value, '  Buy milk  ')
  assert.equal(parseStep('type New todo =   ').value, '  ')
  assert.deepEqual(parseStep('double-click button "Edit"').target, { role: 'button', name: 'Edit' })
  assert.equal(parseStep('open /about ').path, '/about')
})
