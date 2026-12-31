# Changelog

## Unreleased

- Two new flow steps: `select <target> = <option>` chooses an option in a native `<select>`, and `scroll <target>` brings something into view without clicking it.

## 0.2.0 (2026-12-27)

- `record` and `check` can sign in before each route and flow. Set `login` in one-anything.json and supply values through environment variables. Signed-in runs mask those values and omit screenshots.
- `check` reports a missing or changed selection in `marks` when styling alone identifies a link, filter or tab. The design can change. Run `one-anything record` again for older recordings.
- A page that is left while a request is still open no longer holds up the next one for ten seconds.
- After a step, `record` and `check` wait for the page to react even if it was quiet before. On a busy computer a click could be judged before its page opened.
- Names keep their spaces on server-rendered React pages. Chrome drops the space in `All<!-- --> <span>7</span>`, so a correct port was reported as different.
- New examples: [Today](examples/today), a Vite app and its port (228 screens), and [Tour](examples/tour), one React codebase on iPhone, Mac and web.
- [A benchmark](docs/benchmark.md) of One against React Router, Next.js, Expo and Blood.

Recordings from 0.1.0 have to be made again: run `one-anything record`.

## 0.1.0 (2026-12-27)

The first release.

- `scan` reads an Expo, Next.js, Vite or other React app without running it, and lists what One's docs have for each route, package and component.
- `record` and `check` play the original and the port the same way in headless Chrome and list every difference.
- `report` writes the last check as one HTML file.
- `mcp` and `setup` let a coding agent run the loop. The agent cannot edit the recording or accept a difference.
- Two example ports with their recordings: TodoMVC (138 screens) and Notes (54 screens).

Known limits: only the web build is checked, not native builds. Looks are not compared. Pages behind a login and Windows are not supported yet.
