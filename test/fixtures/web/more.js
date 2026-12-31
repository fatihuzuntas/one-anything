// More pages for the fixture apps: frames, slots, states, late data, navigation, dialogs, secrets.
// Each fault maps to the `what` that must catch it and the route or flow that shows it.
import { createHash } from 'node:crypto'

export const MORE_FAULTS = {
  'slotted text changed': ['text', '/widgets'],
  'payment frame dropped': ['frames', '/widgets'],
  'button in the frame renamed': ['controls', '/widgets'],
  'other-origin frame moved': ['frames', '/widgets'],
  'toggle not pressed': ['controls', '/states'],
  'tab not selected': ['controls', '/states'],
  'field not required': ['controls', '/states'],
  'field not read-only': ['controls', '/states'],
  'field not invalid': ['controls', '/states'],
  'current page not marked': ['links', '/states'],
  'one option instead of three': ['controls', '/states'],
  'progress differs': ['controls', '/states'],
  'description lost': ['controls', '/states'],
  'wrong filter marked': ['marks', '/filters'],
  'no filter marked': ['marks', '/filters'],
  'stuck on day': ['marks', '/week'],
  'debounced search broken': ['text', 'search'],
  'sync count wrong': ['text', 'sync'],
  'feed count wrong': ['text', 'feed'],
  'client-side dashboard, server 500': ['status', 'to the dashboard'],
  'redirect to another origin': ['path', '/go'],
  'no confirm before delete': ['dialogs', 'confirm and prompt'],
  'password shown as text': ['controls', 'sign in'],
}

/** The config that plays every page above; the honest port must pass it. */
export const MORE = {
  routes: ['/widgets', '/states', '/filters', '/week', '/go', '/share', '/ticker', '/marks', '/spaces'],
  flows: {
    'hover a link': ['open /filters', 'hover More'],
    'a name with a gap': ['open /filters', 'click "Left 4"'],
    'link named like an option': ['open /states', 'click M'],
    search: ['open /search', 'type Search = milk'],
    sync: ['open /sync'],
    feed: ['open /feed'],
    'to the dashboard': ['open /dash-start', 'click Dashboard'],
    overlay: ['open /overlay', 'click Go on', 'click Remember me'],
    'confirm and prompt': ['open /confirm', 'click Delete', 'click Rename'],
    'sign in': ['open /signin', 'type Password = s3cret-pass'],
  },
}

/** The routes and flows of MORE named in `sources`. */
export const part = (sources) => ({
  routes: MORE.routes.filter((r) => sources.includes(r)),
  flows: Object.fromEntries(Object.entries(MORE.flows).filter(([name]) => sources.includes(name))),
})

const page = (title, body, head = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>${head}</head><body>${body}</body></html>`
const html = (res, status, body) => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }); res.end(body) }

function widgets(fault) {
  const define = `<script>customElements.define('my-card', class extends HTMLElement {
  constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<div><b>Card</b></div><div><slot>Nothing here</slot></div>' }
})</script>`
  const payment = fault === 'payment frame dropped' ? '' : '<iframe title="Payment" src="/frame"></iframe>'
  const ad = `<iframe title="Ad" src="http://127.0.0.1:${fault === 'other-origin frame moved' ? 10 : 9}/"></iframe>`
  return page('Widgets', `<my-card><p>${fault === 'slotted text changed' ? 'Goodbye' : 'Hello'}</p></my-card>${payment}${ad}`, define)
}

function states(fault, port) {
  const options = (fault === 'one option instead of three' ? ['M'] : ['S', 'M', 'L']).map((o) => `<option${o === 'M' ? ' selected' : ''}>${o}</option>`).join('')
  const field = [
    fault === 'field not required' ? '' : ' required',
    fault === 'field not read-only' ? '' : ' readonly',
    fault === 'field not invalid' ? '' : ' aria-invalid="true"',
    fault === 'description lost' ? '' : ' aria-describedby="d"',
  ].join('')
  const tab = port ? 'span role="tab" tabindex="0"' : 'button role="tab"'
  return page('States', `<nav><a href="/states"${fault === 'current page not marked' ? '' : ' aria-current="page"'}>States</a> <a href="/">Home</a> <a href="#m">M</a></nav>
<p><button aria-pressed="${fault === 'toggle not pressed' ? 'false' : 'true'}">Bold</button></p>
<div role="tablist"><${tab} aria-selected="${fault === 'tab not selected' ? 'false' : 'true'}">One</${tab.split(' ')[0]}> <${tab} aria-selected="false">Two</${tab.split(' ')[0]}></div>
<p><input aria-label="Name" value="Ann"${field}> <span id="d">Your full name</span></p>
<p><select aria-label="Size">${options}</select></p>
<div role="progressbar" aria-label="Upload" aria-valuenow="${fault === 'progress differs' ? 70 : 40}" aria-valuemin="0" aria-valuemax="100"></div>
<meter aria-label="Disk" min="0" max="10" value="6"></meter>`)
}

function filters(fault, port, week = false) {
  const chosen = fault === 'no filter marked' ? '' : fault === 'wrong filter marked' ? 'Completed' : 'Active'
  const bar = ['All', 'Active', 'Completed'].map((name) => {
    const mark = name === chosen ? ' class="pick"' : ''
    return port ? `<li><a href="#${name}"><span${mark}>${name}</span></a></li>` : `<li${mark}><a href="#${name}">${name}</a></li>`
  }).join('')
  const period = week && fault !== 'stuck on day' ? 'Week' : 'Day'
  const buttons = ['Day', 'Week', 'Month'].map((name) => `<button${name === period ? ' class="pick"' : ''}>${name}</button>`).join(' ')
  const style = port ? 'a { color: purple; text-decoration: none } .pick { text-decoration: underline }' : '.pick { border-bottom: 2px solid teal }'
  // A server-rendered React page puts a comment between two texts. Chrome then drops the space from the name.
  const gap = port ? '<!-- --> ' : ' '
  return page('Filters', `<ul>${bar}</ul>
<div><button type="button" onclick="this.nextElementSibling.textContent = 'Shown'">Left${gap}<span>4</span></button><p></p></div>
<div>${buttons}</div>
<div role="tablist"><button role="tab">List</button> <button role="tab" class="selected">Grid</button></div>
<div><button style="background: navy; color: white">Save</button> <button>Cancel</button></div>
<div><button>Edit</button> <button>Copy</button> <button style="color: red">Delete</button></div>
<nav><a href="#a" id="focus">A</a> <a href="#b">B</a> <a href="#c">C</a></nav>
<script>document.getElementById('focus').focus()</script>
<nav><a href="#more">More</a> <a href="#news">News</a> <a href="#help">Help</a></nav>
<nav><a href="#d" class="active" aria-disabled="true">D</a> <a href="#e">E</a> <a href="#f">F</a></nav>
<nav><a href="#g" class="active" aria-current="page">G</a> <a href="#h">H</a> <a href="#i">I</a></nav>
<div role="tablist"><button role="tab" class="selected" aria-selected="true">Up</button> <button role="tab">Down</button></div>
<nav><a href="#j" class="active">J</a> <a href="#k" class="selected">K</a> <a href="#l">L</a></nav>`,
  `<style>${style} .active { font-weight: bold } .selected { box-shadow: 0 2px blue } a:focus, a:hover { outline: 2px solid red }</style>`)
}

function marks(port) {
  const pairs = ['text-on-surface', 'on', 'tab--active', 'is-active', 'nav-item_selected'].map((c) =>
    `<nav><a class="${c}" href="#a">${c}</a> <a href="#b">Other</a></nav>`)
  return page('Marks', `<style>
    nav a:first-child { font-weight: bold }
    ${port ? '.bar::after, .dot::before { content:""; background:teal; width:4px; height:2px; position:absolute }'
      : '.bar, .dot { border-bottom:2px solid teal }'}
    @keyframes pulse { to { opacity: .5 } }
    .moving { animation: pulse 1s infinite alternate }
  </style>
  <div><a href="#1"><span class="bar">Red</span></a> <a href="#2"><span>Blue</span></a> <a href="#3"><span>Green</span></a></div>
  <div><a href="#4">Tea</a> <a class="dot" href="#5">Milk</a> <a href="#6">Jam</a></div>
  <div><a href="#7">First<i></i></a> <a href="#8">Next</a></div>
  <div><a class="moving" href="#9">Sun</a> <a href="#10">Moon</a></div>
  <div><a class="${port ? 'moving' : 'dot'}" href="#11">East</a> <a href="#12">West</a> <a href="#13">North</a></div>
  ${pairs.join('')}`)
}

const search = (fault) => page('Search', `<label for="s">Search</label> <input id="s"> <p id="r">Type to search</p>
<script>let t; s.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { r.textContent = '${fault === 'debounced search broken' ? 0 : 3} results for ' + s.value }, 600) })</script>`)

// Data comes in frames 250 ms apart; the page shows it only when it is done.
const late = (title, open) => page(title, `<p id="out">Syncing</p><script>let n = 0
const source = ${open}
source.onmessage = (e) => { if (e.data === 'done') { out.textContent = 'Synced ' + n + ' items'; source.close() } else n++ }</script>`)

function dashStart(fault) {
  const client = fault === 'client-side dashboard, server 500'
  const script = client
    ? `<script>dash.addEventListener('click', (e) => { e.preventDefault(); history.pushState({}, '', '/dashboard'); document.title = 'Dashboard'; document.body.innerHTML = '<h1>Dashboard</h1><p>All good</p>' })</script>`
    : ''
  return page('Start', `<p><a id="dash" href="/dashboard">Dashboard</a></p>${script}`)
}

const confirmPage = (fault) => page('Confirm', `<button id="del">Delete</button> <button id="ren">Rename</button> <p id="out">Ready</p>
<script>
del.onclick = () => { if (${fault === 'no confirm before delete' ? 'true' : "confirm('Delete it?')"}) out.textContent = 'Deleted' }
ren.onclick = () => { out.textContent = 'Hello ' + prompt('New name?', 'Ann'); alert('Renamed') }
addEventListener('beforeunload', (e) => { e.preventDefault(); e.returnValue = '' })
</script>`)

/** Serve one of the pages above, or return false. */
export function more(path, { port, fault, origin, res, state }) {
  const routes = {
    '/scroll': () => page('Scroll', `<p id="status">At top</p><button style="margin-top:2000px">Next item</button>
      <script>addEventListener('scroll', () => { document.querySelector('#status').textContent = 'Scrolled' })</script>`),
    '/widgets': () => widgets(fault),
    '/frame': () => page('Pay', `<h2>Card details</h2><p>Total: 10 USD</p><button>${fault === 'button in the frame renamed' ? 'Submit' : 'Pay'}</button>`),
    '/states': () => states(fault, port),
    '/filters': () => filters(fault, port),
    '/marks': () => marks(port),
    '/spaces': () => page('Spaces', `<p>Sign<!-- --> <!-- -->in</p><button>Signin</button>
      <h2>Check<!-- --> <!-- -->out</h2><a href="/">Checkout</a>
      <button>Paynow</button><iframe title="Order" src="/order"></iframe>`),
    '/order': () => page('Order', '<button>Pay<!-- --> <!-- -->now</button>'),
    '/rows': () => page('Rows', `<table><tbody>${'<tr><td>1<!-- --> <!-- -->kg</td></tr>'.repeat(1000)}</tbody></table>
      <script>
        const body = document.querySelector('tbody')
        const text = body.textContent
        let reads = 0
        Object.defineProperty(body, 'textContent', { get() {
          if (++reads > 1) throw new Error('Read the entire table again')
          return text
        } })
      </script>`),
    '/week': () => filters(fault, port, true),
    '/search': () => search(fault),
    '/sync': () => late('Sync', "new WebSocket('ws://' + location.host + '/ws')"),
    '/feed': () => late('Feed', "new EventSource('/events')"),
    '/dash-start': () => dashStart(fault),
    '/plain': () => page('Plain', '<p>Plain page</p>'),
    '/share': () => page('Share', `<p>Share: ${origin}/note/1</p><p><input aria-label="Link" readonly value="${origin}/note/1"></p>
<p><a href="/note/1">${origin}/note/1</a></p><p><input aria-label="Spaced" value="  two  spaces "></p>`),
    '/ticker': () => page('Ticker', '<p>Tick</p><script>function tick() { setTimeout(tick, 500) } tick()</script>'),
    '/signin-wide': () => page('Sign in', '<label for="pw">Password</label> <input id="pw"><script>if (innerWidth > 800) pw.type = "password"</script>'),
    '/overlay': () => page('Overlay', `<div style="position:relative;display:inline-block"><button onclick="out.textContent = 'Went on'">Go on</button><div style="position:absolute;inset:0;pointer-events:none;background:#0001"></div></div>
<p><label style="position:relative;display:inline-block"><input type="checkbox"><span style="position:absolute;inset:0"></span> Remember me</label></p><p id="out">Not yet</p>`),
    '/banner': () => page('Banner', `<p>News</p><button style="position:absolute;top:600px;left:20px">Subscribe</button>
<div class="cookie-banner" style="position:fixed;bottom:0;left:0;right:0;height:300px;background:#eee">We use cookies</div>`),
    '/confirm': () => confirmPage(fault),
    '/signin': () => page('Sign in', `<label for="pw">Password</label> <input id="pw" type="${fault === 'password shown as text' ? 'text' : 'password'}">`),
    '/echo': () => page('Echo', `<label>Password<input id="pw" type="password"></label>
      <script>pw.oninput = () => {
        const echo = pw.value.replace(' ', '\\n') + '\\nmore'
        console.error(echo)
        alert(echo)
        throw new Error(echo)
      }</script>`),
    '/escape': () => page('Escape', '<button aria-label="Red\u001b[31m alert">x</button>'),
  }
  if (path === '/go') {
    const host = new URL(origin).port
    res.writeHead(301, { location: fault === 'redirect to another origin' ? `http://localhost:${host}/plain` : '/plain' })
    res.end()
    return true
  }
  if (path === '/dashboard') { html(res, fault === 'client-side dashboard, server 500' ? 500 : 200, page('Dashboard', '<h1>Dashboard</h1><p>All good</p>')); return true }
  if (path === '/once') {
    html(res, 200, page('Once', state.once++ ? '<p>Gone</p>' : '<button onclick="this.remove()">Go</button><p>Gone</p>'))
    return true
  }
  if (path === '/flip') { html(res, state.flip++ % 2 ? 500 : 200, page('Flip', '<p>Flip</p>')); return true }
  if (path === '/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
    send4(fault === 'feed count wrong' ? 3 : 4, (data) => res.write(`data: ${data}\n\n`), () => res.end())
    return true
  }
  if (!Object.hasOwn(routes, path)) return false
  html(res, 200, routes[path]())
  return true
}

// The first item comes at once, the rest 100 ms apart: well under 300 ms without data until it is done,
// even on a busy machine. Only the last message changes the page.
function send4(items, write, end) {
  let sent = 0
  const tick = () => {
    if (sent < items) { write(`item ${++sent}`); return }
    write('done')
    clearInterval(timer)
    end()
  }
  const timer = setInterval(tick, 100)
  tick()
}

/** A WebSocket that sends the same frames as /events. */
export function upgrade(req, socket, fault) {
  if (!req.url.startsWith('/ws')) return socket.destroy()
  const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
  socket.on('error', () => {})
  socket.on('data', () => {}) // the client's close frame
  send4(fault === 'sync count wrong' ? 3 : 4, (data) => socket.write(Buffer.concat([Buffer.from([0x81, data.length]), Buffer.from(data)])), () => setTimeout(() => socket.destroy(), 100))
}
