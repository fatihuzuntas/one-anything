---
name: one-anything
description: Port a React app (Expo, Next.js, Vite) to One and prove the port behaves like the original. Use when asked to move an app to One, or to check a port against the original with one-anything (scan, record, check, differences).
---

# Port an app to One and check it with one-anything

one-anything plays the original and the port the same way in headless Chrome and lists every
place they differ. It does not translate code: you write the port, it holds you to the original.
Use the MCP tools `scan`, `record`, `check` and `differences` (each takes the absolute `dir`).
Without the MCP server, run `npx -y github:fatihuzuntas/one-anything <command> -C <dir>` instead.

## Rules

- The original decides. Fix the port, never the recording. Never edit files under `recording/`.
- Never remove flows, routes, viewports or schemes to get a pass. Never shorten a flow that fails on the port.
- Never add an `accept` entry without the user's agreement. Accepting a difference is their decision:
  show them the difference and ask. The entry needs a `why` they agree with.
- A pass covers only what was played, on the web build. Say so when you report.

## Workflow

1. **Scan.** Call `scan` on the original. Read `source`, `routes`, `packages` and `needsPerson`.
   Ask the user about every item under "Needs a person" before you port it. Do not guess.
2. **Write `one-anything.json`** in a folder of its own: the `dir` for record, check and differences. Flows must cover:
   - each control: every button, link, field, checkbox and menu, at least once;
   - each state: empty, one item, many items, and mixed (finish or select only some items);
   - keyboard use: Tab to controls, Enter and Space on them, Escape on dialogs, typing without clicking first;
   - direct addresses: open deep links, filters and dynamic ids straight from `open`, not only by clicking;
   - a missing page: one route that does not exist, to compare the 404.
3. **Serve the original** at the root of a URL, then call `record`. A step that fails in either of
   its two runs stops the recording: fix the flow (the target name, a missing `hover`), not the app.
   So does a status, path or step result that differs between the runs: reset the app's server
   state between runs or add a `wait`. Lines that differ between the runs are listed as unstable
   and not judged; tell the user.
4. **Port one route at a time**, following One's own docs (upgrade.md, routing.md) for the One
   version `scan` names. Run `one check` in the port for portability problems after each route.
5. **Serve the port** on another URL and call `check` (use `only` for the route you just ported
   while you work; finish with a full check).
6. **Read the differences** with `differences`, filtered by `route` and `what`, a page at a time.
7. **Fix the port** and check again, until it passes or only differences the user must judge remain.
8. **Report** what passed, what the user accepted and why, and what a pass does not show (below).

## one-anything.json

```json
{
  "original": "http://localhost:3000",
  "port": "http://localhost:3001",
  "routes": ["/", "/about", "/notes/1", "/missing"],
  "viewports": [{ "width": 390, "height": 844 }, { "width": 1024, "height": 768 }],
  "schemes": ["light"],
  "flows": {
    "add two notes": ["open /", "type New note = Buy milk", "press Enter", "type New note = Call the bank", "press Enter"],
    "finish one of two": ["open /", "type New note = A", "press Enter", "type New note = B", "press Enter", "click checkbox \"A\""],
    "delete with the mouse": ["open /", "type New note = A", "press Enter", "hover text \"A\"", "click \"Delete note\""]
  },
  "clock": "2026-01-15T09:00:00Z"
}
```

Unknown keys are rejected. Defaults: routes `["/"]`, viewports 390x844 and 1024x768, schemes `["light"]`.
Changing routes, viewports, schemes, clock, login steps or flows means `record` again before `check`.
An `accept` entry is `{ "where", "what", "was", "now", "why" }` and must match a difference exactly
(`"where": "*"` for every screen). Only add one when the user agreed.

## Flow steps

| step | does |
| --- | --- |
| `open /path` | load a path; every flow starts with it |
| `click <target>` | move the pointer there and click |
| `double-click <target>` | double-click, for example to edit an item |
| `select <target> = <option>` | choose an option in a native `<select>`, by its text |
| `hover <target>` | move the pointer there, for controls shown only on hover |
| `scroll <target>` | bring it into view without moving the pointer, for parts that react to scrolling |
| `type <target> = <text>` | focus a field and type; spaces after `= ` are typed too |
| `press <key>` | Enter, Tab, Escape, Backspace, Delete, Space, arrows, Home, End, PageUp, PageDown or one character |
| `wait 500ms`, `wait 2s` | wait, at most 30 s; prefer none, each step already waits until the page settles (timeouts up to 1 s included); add one for updates driven by longer timers or intervals |

A target is the accessible name people see: `Add`, `"Add note"`, or a role and a name:
`button "Add"`, `checkbox "Buy milk"`, `link "About"`. `text "Buy milk"` finds plain text.
A missing or ambiguous target fails the step and lists the names on screen: pick one of those.
A pointer step on a target that something else covers (a cookie banner, a sticky bar) fails and
names what covers it: add a step that closes it first.
Ordinary flows mask text typed into a password field as `(secret)`. Use test accounts only.

## Pages behind a login

Add a top-level `"login": ["open /login", "type Email = $APP_EMAIL", "type Password = $APP_PASSWORD", "click Sign in", "hover Sign out"]`.
**End with `hover` on a control only a signed-in user can reach.** Otherwise a silent
refusal can make both apps pass while signed out. `record` warns if the last step isn't `hover`. Every typed
value must be a whole `$NAME`. Have the user set the variables in the CLI or MCP server
environment. Never ask for their values or put them in chat, files or tool arguments.
Use one line and at least four characters after trimming so masking does not hide short words.

Each route or flow signs in separately. A step continues after 10 seconds if the page keeps
changing. A failed step or a visible password field at the end stops the run. The first
page also fails if it redirects to the login path or hash, or shows a password field there.
A trailing slash is ignored. A change-password form elsewhere is fine.
Only screens after login are compared. Login values appear as `<$APP_EMAIL>`
and similar placeholders. Screenshots are off for the whole run. Other data shown by
the app can still appear in the report.

## Reading differences

Each difference is `where` (route, or `flow › n. step`), viewport, scheme, `what`, `was` (original)
and `now` (port); `null` means the line is missing on that side. Fields: `status`, `path`, `step`,
`text`, `headings`, `links`, `controls`, `marks`, `images`, `frames`, `dialogs`, `errors`, `console`, `requests`,
`title`, `lang`, `description`, `canonical`, `overflow`, `focus`, `settled`, `screen`.
Fix the first different step of a flow first: later steps often follow from it.
`step` on the port means a step failed there, usually a target the port names differently or lacks.
Spaces Chrome drops next to HTML comments are restored in the name of the affected element.

`marks` names a choice shown by styling alone. Keep the same item marked, even if you change
a border to an underline. A missing or changed mark fails. Extra emphasis on the port is ignored.
Open different filters directly so a mark can move between buttons. Focus, hover, disabled
items, animations and explicit ARIA states make a group uncertain. The original records
no mark for it. The port can omit that group's mark while it is uncertain. Explicit states
are still checked in `links` and `controls`. Run `record` again for recordings made before `marks`.

## Pitfalls seen on real ports

- One prerendered pages (`+ssg`) serve only the params they list, so ids the user creates
  (a new note) 404 on the port. Use `+ssr` or `+spa` for those routes.
- React Native's `TextInput` leaves the field on Enter. A port with a plain `<input>` keeps the
  cursor there, and `focus` differs after `press Enter`. Blur the field on submit when the original does.
- CSS `::before` and `::after` text is part of an accessible name (`❯ Toggle All Input`).
  Name targets as Chrome reports them, and keep the same text in the port.
- A control shown only on hover has no size until hovered: put `hover` on its row first.
- Mixed state hides bugs: a flow that finishes only some items catches filters and counters
  that a flow finishing all of them misses.
- Text lines follow blocks: the same words split over different block elements count as different.

## What a pass does not show

In your final report, say which routes and flows were played. A check with `only` covered
that route or flow alone. Native targets (iOS, Android) were not run. Styling only helps
identify marked choices. With `login` there are no screenshots to review, so inspect both apps
directly. Otherwise review the screenshots in `one-anything report`.
Speed was not measured. Server state, logins and data not set up the same way for both apps
were not covered. Lines and fields unstable on the original were left out of the comparison.
The check counts those screens as "not judged".
