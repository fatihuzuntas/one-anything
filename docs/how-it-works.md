# How record and check work

You have two web builds of the same app: the original (Expo web, Next, Vite...) and its port to One.
`record` plays a set of steps on the original in headless Chrome and keeps what it shows.
`check` plays the same steps on the port and lists every place the behaviour differs.
This is not a pixel diff. The port may look different; its words, structure, names, links,
controls, navigation, status codes and errors must match.

## one-anything.json

```json
{
  "original": "http://localhost:3000",
  "port": "http://localhost:3001",
  "routes": ["/", "/about", "/missing"],
  "viewports": [{ "width": 390, "height": 844 }, { "width": 1024, "height": 768 }],
  "schemes": ["light"],
  "flows": { "add a todo": ["open /", "type New todo = Buy milk", "press Enter", "click Add", "wait 500ms"] },
  "clock": "2026-01-15T09:00:00Z",
  "accept": [{ "where": "/about", "what": "title", "was": "About us", "now": "About", "why": "Shorter title in the port" }]
}
```

Unknown keys are rejected by name. Both apps must be served at the root of their URL.
Leave out `routes`, `viewports`, `schemes` or `clock` to get the defaults: `["/"]`, 390x844 and 1024x768, `["light"]`, 2026-01-01.

Flow steps: `open /path`, `click <target>`, `double-click <target>`, `hover <target>`, `scroll <target>`, `type <target> = <text>`, `press <key>`, `select <target> = <option>`, `wait 500ms` or `wait 2s`.

A flow starts with `open`. A target is an accessible name (`Add`, `"Add"`) or a role and a name
(`button "Add"`), so the same step works on different markup. The role `text` finds
plain text: `double-click text "Buy milk"`. A missing or ambiguous target fails the
step and lists the names that were on screen. `scroll button "Next item"` brings the control into
view without moving the pointer or clicking.

Options for `record` and `check`: `-C <dir>` (where one-anything.json is), `--url <url>` (instead of
`original` or `port`), `--only <route or flow>`. `record --only` replaces that part of a full recording.

### Pages behind a login

Add `login` to one-anything.json and set the variables in the environment of the CLI or MCP
server. Use a test account and only run against apps you trust with those values.

```json
{
  "original": "http://localhost:3000",
  "port": "http://localhost:3001",
  "login": ["open /login", "type Email = $APP_EMAIL", "type Password = $APP_PASSWORD", "click Sign in", "hover Sign out"],
  "routes": ["/account", "/orders"]
}
```

`login` takes flow steps and starts with `open`. Every `type` value in it must be a single
`$NAME`. Names use letters, digits and underscores and cannot start with a digit. Use one
line without control characters, at least four characters after trimming. Masking a shorter
value could hide differences in unrelated words. Missing, empty or invalid values stop the
command before Chrome starts. Never put values in the config, command line or MCP arguments.

**End with `hover Sign out` or another control only a signed-in user can reach.**
An app can silently refuse a login and show a public page. Without that proof, both apps
could pass while signed out. `record` warns if the last step isn't `hover`.

Each route or flow signs in separately on both apps. Each step waits up to 10 seconds
for the page to settle, then continues. A failed step or a visible password field after
the last step stops the run. So does a redirect back to the login path or hash on the
first page, ignoring a trailing slash. If you requested the login page itself, a visible
password field there stops the run. A change-password form elsewhere is fine.

Only screens after login are compared. Changing a step or variable name requires a new
recording. Rotating the value of a variable does not.

## What is recorded

Every route and every flow step, at every viewport and colour scheme, is one screen. Each route or flow
runs in a fresh browser context, so no storage is shared. Before any page script runs, Date and
Date.now start at `clock` (time then runs on), Math.random is seeded, the timezone is UTC, the locale
en-US, motion is reduced and the colour scheme is set.

After each step the page must settle: loaded, no request in flight (a WebSocket that is still
connecting and an event stream that has not answered count as requests), no DOM change, socket
frame or event-stream message for 300 ms, and no pending `setTimeout` of at most 1 s (so a debounce
is waited for). A page that never settles is captured after 10 s and the screen says `settled: no`;
timeouts that keep setting new ones are not waited for again on that page. An update driven by a
longer timer or an interval, or data that starts arriving more than 300 ms after everything else
went quiet, needs a `wait` step.

A pointer step (`click`, `double-click`, `hover`) aims at the middle of the target and asks the
browser what is there. If something else is (a cookie banner, a sticky bar), the step fails and
names it. An element inside the target, the target's label, or the control a label names counts
as the target; elements with `pointer-events: none` are skipped, as the browser skips them.
`alert`, `confirm` and `prompt` are answered with OK (a prompt with its default text) and listed
under `dialogs`; a "leave this page?" question is answered without being listed.

For each screen:

| what | from |
| --- | --- |
| `status` | HTTP status of the document; empty after a client-side move to another path, which the server never answered |
| `path` | final path, query and hash after redirects, origin removed; the full URL when the page ended on another origin |
| `title`, `lang`, `description`, `canonical` | the document head; canonical as a path |
| `text` | visible text lines in reading order; hidden and aria-hidden content skipped, whitespace collapsed, the app's own origin removed. Shadow DOM is read through its slots. Same-origin iframes are read where they sit, each line prefixed `frame "<title>" › ` |
| `headings` | role heading with level and name |
| `links` | name and href; same-origin hrefs as paths; `current="page"` and the like from `aria-current` |
| `marks` | choices shown by styling alone, such as `marked "Active" among "All", "Active", "Completed"` |
| `controls` | role, name, value (the app's origin removed) and states: `checked`/`not checked` and `pressed`/`not pressed` always, `selected`, `disabled`, `required`, `read-only`, `invalid`, `expanded`/`collapsed` when set, and the description. Select options, progress bars and meters are controls too. A password value is never stored, only `(filled)` |
| `images` | alt text, or `img (no alt)` |
| `frames` | every iframe: title and path when same-origin, title and origin only otherwise |
| `dialogs` | dialogs and alert dialogs by name, and `alert: …`, `confirm: …`, `prompt: …` messages |
| `errors`, `console` | uncaught page errors and console errors, first line only |
| `requests` | same-origin requests that failed or answered 400 or more |
| `overflow` | whether the page scrolls sideways |
| `focus` | the focused element's role and name |
| `step` | why a flow step failed, if it did |

Roles and names for links and controls come from Chrome's accessibility tree.
When Chrome drops a space next to an HTML comment, the check restores it in that element's name.
Screenshots are kept for the report and never compared. With `login`, screenshots are off
because they can show secrets.

### Choices shown by styling

For `marks`, Chrome looks at visible sibling links, tabs or buttons with matching tags and roles,
including one per direct wrapper in a list, navigation bar or tab list. Each needs a distinct
`aria-label` or visible text. Exactly one must stand out and all the rest must look alike.
The check uses colour, background, borders, outline, font weight, text decoration, opacity and
box shadow on the item, its wrapper and its first 20 descendants. It also checks
`::before` and `::after` when they draw content. Chrome hides visited-link colours from page scripts.
Only the names are kept, so a border can become an underline.

For a pair, either item could be the choice. Exactly one needs a class such as `active` or
`selected` as well as a different look. For three or more buttons, the original needs that
clue or a mark that moves between the same buttons at the same viewport and colour scheme.
Otherwise a primary Save or a red Delete could look selected. Open each filter directly to
show the change. Once recorded, the same choice can be recognised on a single screen with `--only`.

Focus, hover, disabled items, animations and explicit ARIA states make a group uncertain.
The original records no mark for it. On the port, a missing mark for that same group is
skipped. Explicit states are still checked in `links` and `controls`.

A missing or changed mark fails. An extra mark on the port alone is ignored because a redesign
can add emphasis. Between the two plays of the original, a mark that appears or disappears is
unstable like any other list line.

### Recording and stability

`record` plays the original twice. It records nothing when a step fails in either run, or when
`step`, `screen`, `status`, `path` or `settled` differ between the runs; it says which, and
suggests fixing the flow, resetting the app's server state between runs (data the first run
saved), or adding a `wait`. Other differences between the runs are unstable: it prints them and
stores them in the recording. For a list such as `text` that is the lines seen in only one run;
`check` then skips only a difference whose `was` is such a line (or whose `was` is missing and
`now` is such a line), and judges the rest of the list. For a single field it is the whole field.

The `recording/` folder holds `recording.json`, the screenshots and `lock.json` (a sha256 of every
file and the routes, viewports, schemes, clock, login and flows it was made with). Never edit it by hand.
If a file or one of those settings changed, or the recording was made by an older version of
one-anything, `check` stops with exit 2 and asks you to record again. `recording.json` also names
the browser, platform and one-anything version that made it; `check` warns, without failing,
when it runs on a different one, because text widths and accessible names can differ.

### Secrets

Login values echoed by the app are replaced with their variable names, like `<$APP_EMAIL>`,
before comparison or output. This includes case changes, URL and form encoding, JSON and HTML
escapes and collapsed spaces. The browser keeps the session in its private context. one-anything never reads or
exports cookies or browser storage. Use test data throughout. Other data the page displays,
including a token the app generates and prints itself, can appear in the recording.

In ordinary flows, text that a `type` step types into a password field of the original is masked as `(secret)` in
`where`, in every captured line, in `check.json`, the report and the output; `lock.json` keeps a
salted hash of it, so changing the text still asks you to record again. Use `login` to keep
credentials out of the flow and its screenshots.

## What is compared

`check` refuses to run when the port URL is the original's, also under another loopback name
(`localhost` and `127.0.0.1` with the same port). It plays the port the same way and compares
each screen field by field. Lists are compared with a longest common subsequence, so one missing line
is one difference. A text line is the text of one block-level element; when the port lays out the same words
in different blocks (for example a flex row instead of inline elements), that counts as a difference.

An `accept` entry hides a difference only when `where`, `what`, `was` and `now` match exactly
(`null` for a missing line). `"where": "*"` means every screen; the rest has no wildcard. An entry that matches nothing is reported and fails the check
(with `--only`, a `"*"` entry is not reported, since it may belong to what was left out).

The summary counts each screen once: different, not judged (no difference, but something on it
was unstable on the original), or the same. A pass only says "The port behaves like the
recording." when every screen was checked and fully judged; with `--only` it says what was
checked, and with screens not judged it says how many.

Exit 0 when nothing differs, 1 on any difference or unused accept entry, 2 for a usage or setup
problem. Zero compared screens is never a pass. `check` writes `.one-anything/check.json` and the port's
screenshots; `report` turns them into `.one-anything/report.html`, one file with no external requests.

## Chrome

Chrome, Chromium or Edge runs headless with a fresh profile, spoken to over a pipe
(`--remote-debugging-pipe`), so it stops by itself when one-anything dies. Ctrl-C, SIGTERM, SIGHUP
and a normal exit also delete the profile; after a hard kill the next run deletes it.

## What a pass does not show

- Routes and flows you did not list. Only what is played is checked.
- Native targets. This checks the web build; iOS and Android are not run.
- Looks. Review the screenshots in the report. With `login` there are no screenshots to review, so inspect both apps directly.
- Speed. Load time and responsiveness are not measured.
- Anything that needs a server state, a login or data you did not set up the same way for both apps.
- Lines and fields that were unstable on the original.
- Cross-origin iframes beyond their title and origin.
- With `--only`, everything else.
