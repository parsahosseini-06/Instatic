# Motion effects

Framer-style effects with GSAP-grade controls and Lenis-style smooth scrolling,
authored per element in the Properties panel's **Motion** view
(`src/admin/pages/site/panels/PropertiesPanel/MotionPanel.tsx`). No third-party
animation library ships: one small runtime plays everything.

## Effects

| Effect | What it does |
| --- | --- |
| Appear | Animates in from a pose when the page loads |
| Hover / Press | Pose while hovered / pressed, springs back after |
| Loop | Endless animation to a pose, optionally mirrored (yoyo) |
| Drag | Element can be dragged on an axis, optionally snapping back |
| Carousel | Children become a scroll-snapping slide row (mouse drag, optional autoplay) |
| Ticker | Children scroll past endlessly (marquee), slow or pause on hover |
| Scroll › Scroll animation | Animates in when the trigger's top crosses a viewport line (GSAP `start: 'top 88%'`), optional replay |
| Scroll › Scroll speed | Parallax: moves faster or slower than the page |
| Scroll › Scroll transform | Pose interpolated along a scroll track, with scrub and ease |
| Scroll › Pin | Sticks while scrolled past: *hold* for a length, or *horizontal* — slides a layer sideways until its end shows (GSAP pin + horizontal scroll); optional min screen width and an active class |
| Scroll › Class toggle | Adds a class when the trigger crosses a line, removes it when scrolled back |
| Page › Smooth scroll | Body only. Lenis-style eased wheel scrolling (lerp, wheel multiplier) and smooth in-page anchor jumps with an offset |

Every element with effects also has an **Origin** (transform-origin).

A pose is opacity, scale, scale X / Y, x / y offset, rotate, blur, clip insets
(percent hidden from each side — a wipe) and draw (SVG stroke drawn, 0–1, for
shape elements). Transitions are springs (stiffness, damping, mass) or tweens
(duration, ease), each with a delay. Eases are CSS's plus GSAP's families:
power1–4, expo, circ and back (in / out / in-out), elastic out and bounce out.

Entrances (appear, scroll animation) can animate the element, **each child**,
or its text split into **each word** / **each letter** (SplitText), with a
stagger between parts.

### Scroll tracking

Scroll transform has a **track**: the element whose scroll position drives it —
this element, the whole page scroll, or any other layer (a section) — and a
**Start** and **End** offset, each "the target's N% line meets the viewport's
M% line" (0 = top, 100 = bottom; GSAP's `'top 80%'` is element 0, viewport 80).
Progress runs 0 → 1 between them, then through the ease; **scrub** makes the pose
lag behind the scroll by about that many seconds. The default is Framer's: from
the target's top meeting the viewport bottom to its bottom meeting the viewport top.

A track whose target is pinned follows the pin's progress instead (a progress
bar under a horizontal-scroll section). Scroll animation and class toggle can
likewise trigger off another layer.

The publisher marks every referenced layer with `data-motion-section="<nodeId>"`
(`motionTargetIds`); the runtime looks targets up by that attribute, or by
`data-node-id` on the editor canvas. Target ids are restricted to nanoid
characters, so they are safe inside the runtime's attribute selector.

## Storage and publishing

- Stored as the `motion` prop, validated by `MotionConfigSchema` (`@core/motion`). An
  invalid config is dropped at publish (`readMotion` returns `null`).
- `renderStandardNode` emits it as `data-motion="<json>"` on the root tag (plus
  `data-motion-appear` for entrance effects). The body has no wrapper, so its
  config goes on `<body>` (`computeBodyOpenTag`). The runtime is registered once
  per page under `instatic.motion` in the module JS/CSS maps, so it is served at
  `/_instatic/module-js/instatic.motion.js` and pages without motion ship no JS.
- The runtime (`src/core/motion/runtime.ts`) is serialised with `toString`, so its
  engine must stay self-contained; the eases, split text, ticker and carousel live in
  `helpers.ts` and are passed in as one parameter (each serialised on its own). It writes the individual
  `translate` / `scale` / `rotate` properties, so an authored `transform` still applies
  — but an authored `transform: scale…(0)` multiplies with it; animate scale from 0
  in the effect instead.
- When it runs it sets `data-motion-ready` on `<html>`, a hook for site CSS that
  should only apply with motion (`html:not([data-motion-ready]) .x { … }` for the static fallback).
- `prefers-reduced-motion: reduce` keeps only carousel and drag.

## Site language and direction

Global head settings carry the site **Language** and **Text direction**
(`settings.language`, `settings.direction`). Both are published on `<html lang dir>`
and applied to the canvas frames, so a right-to-left site lays out RTL while editing.
Horizontal pins slide the other way under RTL.

## Canvas

The canvas shows the resting layout. **Preview** mounts the runtime on the canvas
element for four seconds (entrance effects play immediately; ticker, split text,
pin, class toggle and smooth scroll are skipped there because they add DOM React
owns or take over the page).
