# Adapters

Most web apps can be driven with plain navigation and plain selectors. Some cannot: a
single-page app with its own router loses its state on a full page load, an app behind
SSO needs to be recognised as logged in, an app built on a component framework needs a
moment after `load` before anything is really there.

An adapter is where that knowledge lives, so the rest of the tool stays app-agnostic.
Pick one per demo:

```yaml
app:
  adapter: generic
```

## `generic`

The default, and the right answer for a new demo. It does nothing clever:

```yaml
app:
  adapter: generic
  readySelector: ".app-root"      # optional: what "loaded" looks like
  loginSelector: "input[type=password]"   # optional: what "not logged in" looks like
```

Navigation is `page.goto`. Readiness is `domcontentloaded`, then `readySelector` if you
gave one, then network idle. That is enough for most apps.

## `afas`

Drives Profit Web. Handles the Podium futurizer, the in-app router (a deep link to a
process is slow and sometimes impossible, so it routes client-side instead), the AOL
login probe, and the dev-key dialog.

An environment that imports its podium-js bundle over plain http from another machine is
blocked by Chromium as mixed content. Point it at the same bundle through localhost in
`config.local.json`; `auth` loads the page once more after sign-in so the rewrite applies:

```json
"bundleHost": { "from": "http://10.211.55.2:2000", "to": "http://localhost:2000" }
```

Two actions reach into the view model where no selector will do. Name the object by
`webId`, or by `find`, which matches every object under the open forms whose fields equal
the given values. `pvmInvoke` does not wait for the command, so a command that asks a
question is answered by the next action:

```yaml
- pvmInvoke: { find: { WebType: IUserFilter, Description: Demo filter }, target: DeleteCommand }
- click: { role: button, name: Ja, exact: true }
- pvmSet: { webId: 4711, target: Value, value: 2026 }
```

## Writing one

Only worth it when a demo will not run without it. A single awkward step is better
handled with `optional`, a longer `waitFor`, or a verb of its own in
`demos/<id>/actions.mjs` — see [extending.md](extending.md).

A demo can keep an adapter to itself, which is the right place to start:

```yaml
app:
  adapter: ./adapter.mjs      # relative to the demo folder
```

It is spread over `generic`, so implement only what differs. Move it into
`src/adapters/` and register it in `src/adapters/index.mjs` when a second demo needs it.
Every method is optional in the sense that the generic version is a reasonable answer.

| Method | Contract |
| --- | --- |
| `onContextReady(context, config)` | before the first page. Route interception and init scripts go here. |
| `waitForApp(page, config, timeout)` | resolve when the app is usable, not merely loaded |
| `navigate(page, config, url)` | return `true` if you got there. Return `false` and the caller does a plain `goto`, so returning `false` is always safe. |
| `afterLoad(page, config)` | after any full load. Dismiss whatever your app greets you with. |
| `onRecordingStart(page)` | the camera is about to roll |
| `needsLogin(page, config)` | `true` means stop and tell them to run `auth` |
| `isSignedIn(context, config)` | what `auth` waits for before saving the session |
| `doctorChecks(config)` | extra `doctor` rows as `[label, ok, hint]` |
| `dumpDiagnostics(page)` | whatever the app can tell you when something went wrong |
| `actions` | `{ verbName(ctx, action, value) }`, this adapter's own actions |

Keep app-specific behaviour behind this line. If you find yourself writing the name of
an app anywhere outside `src/adapters/`, it belongs in an adapter.
