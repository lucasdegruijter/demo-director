# Style

How the final video looks and sounds is decided when it is rendered. The recording holds
only the app, the cursor and the highlights; the window around it, the camera, the cards,
the transitions, the subtitles, the progress bar and the sound are added by `render` from
the **theme**. Changing any of it is a `pnpm run render`, never a new take.

```yaml
# demos/<id>/demo.yaml
theme:
  preset: paper
  transition: { type: zoom }
  music: { file: music/bed.mp3 }
```

The theme is layered like the rest of the config: built-in defaults, then the preset, then
`theme` in `config.json`, `demo.yaml` and `config.local.json`. You only write what differs.

This applies to takes recorded as timeline version 2 (see [timeline.md](timeline.md)). An
older take has its chrome burned in and is stitched as it always was.

## Presets

| `theme.preset` | Look |
| --- | --- |
| `graphite` | the default. Neutral near-black with a soft light from above, white type, one blue accent |
| `paper` | the same look on warm off-white, with dark type |
| `midnight` | graphite with a faint cool tint and two slow, desaturated colour fields |
| `aurora` | dark, with muted violet and cyan colour fields drifting behind the window |
| `sunset` | dark and warm: muted orange and pink colour fields |
| `classic` | the look from before themes: the page fills the frame, subtitles sit on top of it, flat cards, hard cuts, no zoom |

`mono` and `mono-light` are older names for `graphite` and `paper`.

A preset is a plain object in `src/compose/theme.mjs`. Every key below can be overridden
on top of it.

## What a render adds

**The window.** The page sits in a window with rounded corners, a soft shadow and a slim
title bar. With the defaults a 16:9 page takes about 87% of the frame's width. Subtitles sit
in the strip below it, so they never cover the app; with `captions: false` the window is
centred and takes about 92%.

**The camera.** It moves in on what is happening and back out again. See
[How the zoom decides](#how-the-zoom-decides).

**Cards.** They are HTML pages rendered frame by frame, so they look the same on every
machine. Their text comes from the script: see
[scene-schema.md](scene-schema.md#intro-and-outro).

- The **intro** sets the title word by word, lists the scenes, and shows the product itself:
  the first frame of the first scene in its window, tilted and slowly drifting.
- A **chapter card** before each scene has its number, its title, and the same tilted look at
  the scene that is coming. At the end of the card that window straightens and grows into
  exactly the place the scene's window has, so the scene starts without a cut.
- The **outro** is a grid of tiles, one per scene: a picture from the scene, its title and
  one line about it.
- **Information cards** (a figure that counts up, a list, a quote, a before and after) go
  wherever the script puts them: see [scene-schema.md](scene-schema.md#information-cards).

**Transitions.** Neighbouring clips overlap by the transition. A scene is held still for
that long at either end, so a transition never runs over narration and the audio stays
exactly where the recording put it. Where a card's window settles into the scene, the two
are always crossfaded, whatever the theme's transition is.

**Light.** A faint dot grid drifts behind everything and slides a little against the camera
when it moves in. The corners of the picture are slightly darker. When a scene starts, a
highlight runs once along the border of its window.

**Subtitles and the chapter label.** One subtitle per narrated beat. Its words light up as
they are spoken; the ones still to come are dimmed. There are no word timings, so the length
of the narration is shared out over the words by their length. The chapter number and title
sit in the window's title bar.

**The progress bar.** A thin bar over the whole video, cut into one segment per chapter. When
a chapter starts, its number and title show above its segment for a moment.

**Sound.** Silent by default. Optionally a soft whoosh on each transition, a click on each click, optionally
music under everything.

## Theme keys

Sizes are in pixels of a 1080-line picture and scale with `output.resolution`.

### Colour and type

| Key | Meaning |
| --- | --- |
| `accent` | the one colour: the progress bar, check marks, and the recorder's highlights and click ripples |
| `accent2` | chapter numbers on cards, and the far end of the recorder's highlight gradient. Defaults to `accent`, which keeps both a single colour |
| `keyBadges` | `{ press, typing }`: whether the recorder shows a badge for pressed keys (default on) and for typed text (default off). Read while recording, so changing it needs a new take. See [actions.md](actions.md) |
| `ink`, `inkMuted` | text on the background, and its quieter variant |
| `font`, `fontDisplay`, `fontMono` | body text, card titles, numbers and labels. Use fonts installed on the machine; nothing is fetched |
| `captions` | `false` renders no subtitles and gives the window the room |

### `background`

| Key | Default | Meaning |
| --- | --- | --- |
| `type` | `mesh` | `mesh` (a gradient with colour fields), `gradient` or `solid` |
| `colors` | | the gradient's stops, or the one colour of `solid` |
| `angle` | `180` | direction of the gradient, in degrees |
| `blobs` | | the colour fields of a mesh: `{ color, x, y, size }`, with `x`/`y` the centre and `size` the diameter, all in percent of the frame width or height |
| `animate` | `false` | let the colour fields drift |
| `driftPx` | `90` | how far they drift |
| `periodS` | `19` | how long one drift takes, in seconds |
| `grain` | `0.05` | film grain, 0 to about 0.1. Keeps dark gradients from banding |

### `frame`

| Key | Default | Meaning |
| --- | --- | --- |
| `show` | `true` | `false` lets the page fill the frame, with subtitles on top of it |
| `radius` | `12` | corner radius of the window |
| `bar` | `true` | the title bar |
| `barHeight` | `32` | |
| `barColor`, `barInk` | | the bar and the text on it |
| `dots` | `mono` | the three window buttons: `mono` or `color` |
| `title` | `host` | what the pill in the bar says: `host` (the host of the page each scene was recorded on; the demo title for a local server), `scene`, `demo`, `none`, or any text of your own |
| `shadow` | | a CSS `box-shadow` |
| `border` | | colour of the hairline around the window |
| `marginTop`, `marginSide` | `16`, `72` | the least room above and beside the window. Lower `captionStyle.zone` as well to make the window larger still |

### `zoom`

| Key | Default | Meaning |
| --- | --- | --- |
| `auto` | `true` | `false` leaves the camera still unless the script asks for a `zoom` |
| `maxScale` | `1.7` | the closest the camera gets to a highlight or a field being typed in |
| `maxUpscale` | `1.35` | how far a recorded pixel may be enlarged before the camera stops moving in. Keeps a recording made at 1x from going soft; `maxScale` and `pointScale` are lowered to fit |
| `pointScale` | `1.45` | how close it gets to a click |
| `minScale` | `1.12` | a zoom smaller than this is not worth the movement and is skipped |
| `easeMs` | `750` | how long a move takes |
| `holdMs` | `1600` | how long it stays after a click or after typing ends |
| `mergeMs` | `1500` | things closer together in time than this are treated as one moment |
| `padding` | `70` | room kept around what it looks at, in page pixels |

### `cards`

| Key | Default | Meaning |
| --- | --- | --- |
| `intro`, `chapter`, `outro` | `true` | switch a kind of card off for the whole demo |
| `introMs`, `outroMs` | `6000`, `6400` | how long they stay |
| `chapterMs` | `pacing.cardMs` | how long a chapter card stays, before its window starts to settle |
| `infoMs` | `5200` | how long an information card without narration stays |
| `kinetic` | `true` | titles come in word by word. `false` fades them in whole |
| `hero` | `true` | the product beside the title on the intro. `false` gives the agenda that room |
| `preview` | `true` | the tilted window on chapter cards, and its settling into the scene. `false` is a plain card and the theme's transition |
| `bento` | `true` | the outro as a grid of tiles with pictures. `false` is a list of titles |
| `tilt` | `16` | how far the floating window is turned, in degrees |
| `landMs` | `900` | how long it takes to settle into the scene. Added to the length of the card |
| `align` | `left` | `left` or `center` |
| `background` | none | a CSS colour or gradient for cards only, instead of the theme background |

The floating window needs the window frame and left-aligned cards: with `frame.show: false`
or `align: center` the cards are plain.

### `light`

| Key | Default | Meaning |
| --- | --- | --- |
| `sweep` | `true` | the highlight along the window's border when a scene starts, and across the floating window on cards |
| `sweepColor` | white | its colour. `paper` uses the accent, because white does not show on white |
| `texture` | `dots` | the grid behind everything: `dots`, `lines` or `none` |
| `textureOpacity`, `textureSize` | `0.1`, `28` | how strong it is, and the distance between dots |
| `driftPx` | `14` | how far the grid drifts. `0` holds it still |
| `parallaxPx` | `26` | how far it slides against the camera at most. `0` for none |
| `vignette` | `0.32` | how dark the corners get, 0 to 1 |
| `depth`, `glow` | `0.55`, `0.07` | the shadow under the floating window, and the soft light around it |

### `transition`

| Key | Default | Meaning |
| --- | --- | --- |
| `type` | `fade` | `fade`, `slide`, `slide-up`, `zoom`, `wipe`, `blur`, `circle`, `fade-black`, or `none` for a hard cut. Any other name is passed to ffmpeg's `xfade` as is |
| `durationMs` | `400` | |

### `captionStyle`

| Key | Default | Meaning |
| --- | --- | --- |
| `size`, `weight` | `26`, `500` | the text. A long subtitle wraps onto a second line; one too long for its strip even then is set smaller until it fits |
| `color` | `ink` | |
| `background`, `border` | `transparent` | a pill behind the text, for themes that put subtitles over the page |
| `radius` | `14` | |
| `maxWidth` | `1280` | |
| `zone` | `92` | height of the strip below the window that subtitles live in; room for two lines |
| `words` | `true` | light the words up as they are spoken. `false` shows the whole line at once |

### `chip`, `progress`

| Key | Default | Meaning |
| --- | --- | --- |
| `chip.show` | `true` | the chapter number and title in the title bar. A `chapter:` action in the script changes the title from that moment on |
| `progress.show` | `true` | |
| `progress.position` | `bottom` | or `top` |
| `progress.height` | `3` | |
| `progress.color` | `accent` | the fill |
| `progress.segments`, `progress.gap` | `true`, `6` | one segment per chapter, intro and outro included, and the gap between them. `false` is one bar with a thin tick per scene |
| `progress.labels` | `true` | the chapter's number and title above its segment for a few seconds when it starts |

### `music`, `sound`

| Key | Default | Meaning |
| --- | --- | --- |
| `music.file` | none | an audio file, relative to the demo folder or the repository root |
| `music.volume` | `0.16` | 0 to 1 |
| `music.duck` | `true` | lower the music while somebody is speaking |
| `music.fadeMs` | `1800` | fade in at the start and out at the end |
| `sound.whoosh`, `sound.whooshVolume` | `false`, `0.12` | on every transition |
| `sound.click`, `sound.clickVolume` | `false`, `0.35` | on every click in the recording, twice for a double click |

## How the zoom decides

The recorder writes down what happened and where: clicks, typing, highlights, scrolls. The
camera is worked out from that list, scene by scene.

- A **click** or a **typed field** pulls the camera in. It leaves early enough to have
  arrived when the click lands, stays for `holdMs`, and eases back out.
- A **highlight** pulls it in for as long as the highlight is up, and never so far that the
  ring or its label is cut off, wherever the label was placed. A highlight that covers most
  of the page moves nothing. The camera does not leave a highlight for the next thing while
  it is still up.
- Things that happen close together, in time and on the page, are framed **together**: one
  move that shows all of them, rather than a camera that hops. If they are too far apart to
  share a frame it pans from one to the next without zooming out in between.
- A **scroll** of the page sends it back out, because what it was looking at is about to
  move. It is out before the scroll starts and does not move in again until the scroll has
  ended. A highlight that travels with the page is the exception: the camera stays in and
  pans along with it. Scrolling inside one element moves nothing.
- A `zoom:` action in the script **overrides** all of this for as long as it lasts, until
  its `duration` runs out, a `zoomOut`, or the end of the beat.

The picture is cut from the full-resolution recording. A screen recording on a Retina
display has pixels to spare, so a zoom is as sharp as the rest. A take made with
`--capture playwright` is 1x: at 1080p the camera then stops at about 1.45 instead of 1.7
(`maxUpscale`). A `zoom:` in the script is never limited.

If the camera does something you do not want in one place, put a `zoom:` there. If you do
not want it anywhere, set `zoom.auto: false`.

## Adding music

```yaml
theme:
  music:
    file: music/bed.mp3   # demos/<id>/music/bed.mp3
    volume: 0.14
```

The file is looped to the length of the video, faded in and out, and turned down under
narration. Keep it instrumental and quiet; it is there to fill the silences on cards and
transitions, not to be noticed. Music files are yours to supply and to license.

## Speed and the cache

Composed scenes, cards and every still are kept in `demos/<id>/out/cache/`, keyed by what
went into them. A second render after changing one subtitle recomposes one scene.

The cards are what a first render spends its time on: every frame of one is a screenshot.
A ninety-second demo of three scenes renders in about 40 seconds on an Apple M-series laptop
the first time and about 7 seconds when nothing but the final join has to be redone.
Deleting the cache folder is always safe.

## Trying a look without a recording

```sh
node scripts/smoke-render.mjs --preset paper
node scripts/smoke-render.mjs --theme '{"transition":{"type":"zoom"},"captions":false}'
node scripts/smoke-render.mjs --cards
```

draws a made-up app, writes a timeline with every kind of event next to it, and renders it
to `demos/smoke/out/render-fixture/`. `--cards` adds one information card of every kind
between the scenes and one inside a scene. Clicks are marked with a red cross, so a frame taken
mid-zoom shows whether the camera landed on them.
