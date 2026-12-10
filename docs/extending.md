# Extending the tool

The built-in verbs cover the demos written so far. They are not a fixed vocabulary, and a
demo that needs something they cannot express is not a demo that should be contorted into
them. Add what you need.

There are three places to put it. Pick the smallest one that fits.

## 1. An action, for this demo only

`demos/<id>/actions.mjs`. Loaded automatically if it exists, no registration anywhere.
So is every `.mjs` file in `demos/<id>/actions/`, in the same form, so that agents writing
different scenes each keep their verbs in a file of their own, `actions/<scene>.mjs`. A
verb name may exist once across all of them; a second definition is an error, not an
override.

```js
export default {
  async waitForArticle(ctx, action) {
    await ctx.page.waitForFunction(
      () => document.querySelector("#mw-content-text")?.innerText.length > 400,
      { timeout: action.timeout ?? 15000 },
    );
  },

  async seedCart(ctx, action, value) {
    for (const sku of value.skus) {
      await ctx.run({ click: `[data-sku="${sku}"] .add` });
      await ctx.run({ waitFor: ".cart-count" });
    }
  },
};
```

Each key becomes a verb in the script, and behaves like a built-in — it appears in
`dryrun.json`, honours `optional`, and fails the run when it throws.

```yaml
- waitForArticle:
- seedCart: { skus: [A1, B2] }
```

Custom verbs win over an adapter's verb of the same name.

### What a verb is handed

`(ctx, action, value)`, where `value` is whatever the YAML key held and `action` is the
whole normalised action, so `{ seedCart: { skus, timeout } }` gives you `action.timeout`
as well as `value.skus`.

| On `ctx` | What |
| --- | --- |
| `page`, `context` | Playwright, unwrapped |
| `config` | the merged config, including `config.demo.dir` |
| `adapter` | the adapter in force |
| `locate(spec)` | resolve a target the way every built-in does, all documented forms |
| `point(spec)` | glide the drawn cursor to a target and return `{ locator, point }` |
| `run(action)` | run a built-in, so a verb can compose them |
| `report` | the dry-run report, or `null` |
| `fast` | `true` in a `--fast` dry run: skip any pause that is only there for the viewer |
| `event(type, data)` | note something in the timeline for the renderer, timed now |
| `preview` | `true` in a dry run, where nothing is captured |

### Telling the renderer what happened

A verb that goes through `ctx.point()` and `ctx.run()` is already in the timeline, because the
built-ins it runs log themselves. One that acts on the page directly should say so, or the
camera will not know to look:

```js
async pickSwatch(ctx, action, value) {
  const swatch = ctx.locate(`[data-colour="${value}"]`);
  const box = await swatch.boundingBox();
  await swatch.dispatchEvent("pointerdown");
  ctx.event("click", { x: box.x + box.width / 2, y: box.y + box.height / 2 });
},
```

Coordinates are CSS pixels of the viewport, rects are `{ x, y, w, h }`. Use a type from
[timeline.md](timeline.md) to get the renderer's stock behaviour, or one of your own, which
renderers ignore unless taught otherwise. In a dry run `event` does nothing.

Use `ctx.point()` rather than clicking a locator directly whenever the viewer should see
the interaction happen. That is what makes a custom verb look like the built-ins on
camera.

## 2. An adapter, for this demo's app

When the difference is not one action but how the app behaves — how it boots, how it
navigates, how it tells you it is logged in — write an adapter and point at it from
`demo.yaml`:

```yaml
app:
  adapter: ./adapter.mjs
```

The path is relative to the demo folder. It is spread over `generic`, so implement only
what differs. The full contract is in [adapters.md](adapters.md).

Move it into `src/adapters/` and give it a name only when a second demo needs it.

## 3. The tool itself

Change `src/` when the gap is general — a verb any demo might want, a capture option, a
better report. The bar is that it makes sense to somebody demoing a different app.

If you do:

- keep it app-agnostic. Anything that names one application belongs in an adapter.
- document it. A verb that is not in [actions.md](actions.md) does not exist as far as
  the next person, or the next agent, is concerned.
- make it visible to the report. An action that cannot fail loudly is worse than no
  action, because a dry run will call it clean.

## The one thing not to do

Do not reach for `eval` to paper over a missing verb. It runs, it reports `ok`, and it
tells nobody what it was for. A named action in `demos/<id>/actions.mjs` is barely more
work and is honest about what it does when it stops working.
