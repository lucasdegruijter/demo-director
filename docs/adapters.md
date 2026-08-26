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
login probe, and the dev-key dialog. Adds two actions, `pvmInvoke` and `pvmSet`, for
reaching into the view model where no selector will do.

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
