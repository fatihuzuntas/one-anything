import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { finishMarks } from '../src/play.js'
import { BASE, harness, readJson, skip } from './fixtures/web/harness.js'
import { serve } from './fixtures/web/apps.js'

const FLOW = 'add a todo'

test('a button mark must move between screens, not just between layouts', () => {
  const screen = (where, viewport, line) => ({
    where, viewport, scheme: 'light', capture: { marks: [{ line, group: 'period' }, { line: 'Delete', group: 'actions' }] },
  })
  const screens = [screen('/', '390x844', 'Day'), screen('/week', '390x844', 'Week'), screen('/', '1024x768', 'Week')]
  finishMarks(screens)
  assert.deepEqual(screens.map((s) => s.capture.marks), [['Day'], ['Week'], []])
})

// The tests share only the recording, which each one copies: they run side by side.
describe('record and check in headless Chrome', { skip, concurrency: true }, () => {
  const h = harness()
  let original, honest, recorded, base
  const copy = (change = {}) => h.copy(recorded, { ...base, ...change })

  before(async () => {
    ;[original, honest] = await Promise.all([serve('original'), serve('port'), h.start()])
    base = {
      ...BASE, original: original.url, port: honest.url, routes: ['/', '/about', '/missing', '/old'],
      flows: { [FLOW]: ['open /', 'type New todo = Buy milk', 'click Add'] },
    }
    recorded = h.folder(base)
    const { code, out } = await h.call(recorded, 'record')
    assert.equal(code, 0, out)
  })

  after(async () => {
    await h.stop()
    await Promise.all([original?.close(), honest?.close()])
  })

  test('record keeps every screen, a lock and no unstable fields', () => {
    const rec = readJson(recorded, 'recording', 'recording.json')
    assert.equal(rec.version, 3)
    assert.equal(rec.screens.length, 7)
    assert.deepEqual(rec.unstable, [])
    const lock = readJson(recorded, 'recording', 'lock.json')
    assert.equal(Object.keys(lock.files).length, 8)
    const home = rec.screens.find((s) => s.where === '/')
    assert.ok(home.capture.text.includes('No todos yet'), 'waits for the fetch before capturing')
    assert.equal(rec.screens.find((s) => s.where === '/old').capture.path, '/about')
    assert.equal(rec.screens.find((s) => s.where === '/missing').capture.status, '404')
  })

  test('the honest port passes', async () => {
    const dir = copy()
    const { code, out } = await h.call(dir, 'check')
    assert.equal(code, 0, out)
    assert.match(out, /The port behaves like the recording\.\n$/)
    const result = readJson(dir, '.one-anything', 'check.json')
    assert.equal(result.summary.same, 7)
    assert.ok(existsSync(join(dir, result.screens[0].port)))
  })

  // The planted faults are in faults.test.js, which has its own Chrome.

  test('events mask a value split across lines before keeping only the first line', async () => {
    const dir = h.folder({ ...BASE, original: original.url, routes: [], flows: { echo: ['open /echo', 'type Password = split here'] } })
    const r = await h.call(dir, 'record')
    assert.equal(r.code, 0, r.out)
    const c = readJson(dir, 'recording', 'recording.json').screens.at(-1).capture
    assert.deepEqual(c.console, ['(secret)'])
    assert.deepEqual(c.dialogs, ['alert: (secret)'])
    assert.match(c.errors[0], /Error: \(secret\)$/)
  })

  test('an exact accept entry lets a difference pass; an unused one fails', async () => {
    const app = await serve('port', 'wrong title')
    try {
      const accept = ['/about', '/old'].map((where) => ({ where, what: 'title', was: 'About us', now: 'About', why: 'Shorter title' }))
      const accepted = await h.call(copy({ accept }), 'check', '--url', app.url)
      assert.equal(accepted.code, 0, accepted.out)
      assert.match(accepted.out, /2 accepted/)
    } finally {
      await app.close()
    }
    const unused = await h.call(copy({ accept: [{ where: '/', what: 'title', was: 'Todos', now: 'Todo', why: 'old' }] }), 'check')
    assert.equal(unused.code, 1, unused.out)
    assert.match(unused.out, /matched nothing/)
  })

  test('a tampered recording or changed config means record again', async () => {
    const dir = copy()
    const png = join(dir, 'recording', 'shots', '0001.png')
    writeFileSync(png, Buffer.concat([readFileSync(png), Buffer.from([0])]))
    let r = await h.call(dir, 'check')
    assert.equal(r.code, 2)
    assert.match(r.out, /shots\/0001\.png changed.*record again/i)
    r = await h.call(copy({ routes: ['/'] }), 'check')
    assert.equal(r.code, 2)
    assert.match(r.out, /"routes" .* changed/)
    r = await h.call(copy(), 'check', '--url', original.url)
    assert.equal(r.code, 2)
    assert.match(r.out, /is the original's URL/)
  })

  test('select chooses an option in a <select>', async () => {
    const dir = h.folder({
      ...BASE, original: original.url, port: honest.url,
      routes: [],
      flows: { pick: ['open /states', 'select Size = L'] },
    })
    let r = await h.call(dir, 'record')
    assert.equal(r.code, 0, r.out)
    const rec = readJson(dir, 'recording', 'recording.json')
    const screen = rec.screens.at(-1)
    const size = screen.capture.controls.find((c) => /"Size"/.test(c))
    assert.match(size ?? '', /"L"/)
    r = await h.call(dir, 'check')
    assert.equal(r.code, 0, r.out)
  })

  test('scroll brings a named control into view', async () => {
    const dir = h.folder({ ...base, routes: [], flows: { scroll: ['open /scroll', 'scroll button "Next item"'] } })
    const r = await h.call(dir, 'record')
    assert.equal(r.code, 0, r.out)
    const screens = readJson(dir, 'recording', 'recording.json').screens
    assert.ok(screens.at(-1).capture.text.includes('Scrolled'))
    const checked = await h.call(dir, 'check')
    assert.equal(checked.code, 0, checked.out)
  })

  test('select names the options when the one asked for is missing', async () => {
    const dir = h.folder({ ...BASE, original: original.url, port: honest.url, routes: [], flows: { pick: ['open /states', 'select Size = XL'] } })
    const r = await h.call(dir, 'record')
    assert.equal(r.code, 2)
    assert.match(r.out, /"Size" has no option "XL"\. Options: S, M, L/)
  })
})
