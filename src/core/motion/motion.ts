/**
 * Motion effects: Framer-style interactions, with GSAP-grade controls and a
 * Lenis-style smooth scroll, that an author attaches to one element from the
 * Properties panel's Motion view.
 *
 * Stored as the `motion` prop (next to `showIf` / `htmlAttributes`), so it
 * rides the generic prop pipeline: collab, undo and persistence need nothing
 * new. The publisher reads it back with `readMotion`, emits it as a
 * `data-motion` attribute on the element's root tag (on `<body>` for the page
 * body), and ships the shared vanilla runtime (`./runtime`) through the
 * module-JS channel — one deferred script per page that has any motion.
 *
 * The effects mirror Framer's effect menu, each optional and composable:
 *  - appear:          animate in from a pose when the page loads
 *  - scrollAnimation: animate in when a trigger line is crossed (GSAP "top 88%")
 *  - scrollSpeed:     the element moves faster or slower than the page
 *  - scrollTransform: scroll-linked pose between two offsets of a tracked
 *                     section, optionally smoothed (GSAP scrub)
 *  - pin:             stick the element while the page scrolls on; optionally
 *                     scroll one of its layers sideways (horizontal scroll)
 *  - classToggle:     add a class once a trigger line is crossed
 *  - hover / press:   pose while hovered / pressed
 *  - loop:            endless animation to a pose, optionally mirrored
 *  - drag:            the element can be dragged, optionally snapping back
 *  - ticker:          the element's children scroll past endlessly (marquee)
 *  - carousel:        the element's children become a snapping slide row
 *  - smoothScroll:    page body only — eased, Lenis-style wheel scrolling
 */

import { Type, safeParseValue, type Static } from '@core/utils/typeboxHelpers'

export const MOTION_PROP_KEY = 'motion'

/** An offset from the element's resting state. Omitted keys stay at rest. */
export const MotionPoseSchema = Type.Object(
  {
    opacity: Type.Optional(Type.Number({ minimum: 0, maximum: 1 })),
    x: Type.Optional(Type.Number()),
    y: Type.Optional(Type.Number()),
    scale: Type.Optional(Type.Number({ minimum: 0 })),
    scaleX: Type.Optional(Type.Number({ minimum: 0 })),
    scaleY: Type.Optional(Type.Number({ minimum: 0 })),
    rotate: Type.Optional(Type.Number()),
    blur: Type.Optional(Type.Number({ minimum: 0 })),
    /** clip-path inset, percent hidden from each side (a wipe). */
    clipTop: Type.Optional(Type.Number({ minimum: 0, maximum: 100 })),
    clipRight: Type.Optional(Type.Number({ minimum: 0, maximum: 100 })),
    clipBottom: Type.Optional(Type.Number({ minimum: 0, maximum: 100 })),
    clipLeft: Type.Optional(Type.Number({ minimum: 0, maximum: 100 })),
    /** SVG stroke drawn, 0–1 (shapes only). */
    draw: Type.Optional(Type.Number({ minimum: 0, maximum: 1 })),
  },
  { additionalProperties: false },
)
export type MotionPose = Static<typeof MotionPoseSchema>
export type MotionPoseKey = keyof MotionPose

/** GSAP's ease names, plus CSS's. */
export const MOTION_EASES = [
  'linear', 'ease', 'easeIn', 'easeOut', 'easeInOut',
  'power1In', 'power1Out', 'power1InOut',
  'power2In', 'power2Out', 'power2InOut',
  'power3In', 'power3Out', 'power3InOut',
  'power4In', 'power4Out', 'power4InOut',
  'expoIn', 'expoOut', 'expoInOut',
  'circIn', 'circOut', 'circInOut',
  'backIn', 'backOut', 'backInOut',
  'elasticOut', 'bounceOut',
] as const
export type MotionEase = (typeof MOTION_EASES)[number]
const EaseSchema = Type.Union(MOTION_EASES.map((ease) => Type.Literal(ease)))

export const MotionTransitionSchema = Type.Object(
  {
    type: Type.Union([Type.Literal('spring'), Type.Literal('tween')]),
    /** Tween length in seconds. */
    duration: Type.Number({ minimum: 0, maximum: 60 }),
    /** Seconds before the animation starts. */
    delay: Type.Number({ minimum: 0, maximum: 60 }),
    ease: EaseSchema,
    stiffness: Type.Number({ minimum: 1, maximum: 2000 }),
    damping: Type.Number({ minimum: 0, maximum: 200 }),
    mass: Type.Number({ minimum: 0.1, maximum: 20 }),
  },
  { additionalProperties: false },
)
export type MotionTransition = Static<typeof MotionTransitionSchema>

/**
 * What a scroll effect follows. `''` is the element itself, `'page'` the whole
 * page scroll, anything else the id of another node on the page (a section),
 * which the publisher marks with `data-motion-section`.
 */
export const MOTION_TARGET_PATTERN = '^[A-Za-z0-9_-]{0,64}$'
const TargetSchema = Type.String({ pattern: MOTION_TARGET_PATTERN })
export const MOTION_TARGET_SELF = ''
export const MOTION_TARGET_PAGE = 'page'

/** A point along an element or the viewport, in percent from its top. */
const PercentSchema = Type.Number({ minimum: 0, maximum: 100 })

/** GSAP's "top 80%": when the target's `element`% line meets the viewport's `viewport`% line. */
export const MotionScrollOffsetSchema = Type.Object({
  element: PercentSchema,
  viewport: PercentSchema,
}, { additionalProperties: false })
export type MotionScrollOffset = Static<typeof MotionScrollOffsetSchema>

export const MotionScrollTrackSchema = Type.Object({
  target: TargetSchema,
  /** Progress 0: scroll position where this offset is reached. */
  start: MotionScrollOffsetSchema,
  /** Progress 1. */
  end: MotionScrollOffsetSchema,
}, { additionalProperties: false })
export type MotionScrollTrack = Static<typeof MotionScrollTrackSchema>

/** Framer's default: from entering the viewport bottom to leaving its top. */
export const DEFAULT_SCROLL_TRACK: MotionScrollTrack = {
  target: MOTION_TARGET_SELF,
  start: { element: 0, viewport: 100 },
  end: { element: 100, viewport: 0 },
}

/** What an entrance animates: the element, each child in turn, or its text split up (GSAP SplitText). */
const AnimateSchema = Type.Union([
  Type.Literal('self'), Type.Literal('children'), Type.Literal('words'), Type.Literal('chars'),
])
export type MotionAnimateTarget = Static<typeof AnimateSchema>

const CLASS_NAME_PATTERN = '^(-?[_a-zA-Z][_a-zA-Z0-9-]{0,63})?$'

export const MOTION_ORIGINS = [
  'center', 'top', 'bottom', 'left', 'right', 'top left', 'top right', 'bottom left', 'bottom right',
] as const

export const MotionConfigSchema = Type.Object(
  {
    /** transform-origin for every pose effect on the element. */
    origin: Type.Optional(Type.Union(MOTION_ORIGINS.map((origin) => Type.Literal(origin)))),
    appear: Type.Optional(Type.Object({
      from: MotionPoseSchema,
      transition: MotionTransitionSchema,
      animate: AnimateSchema,
      /** Seconds between parts when animating children, words or chars. */
      stagger: Type.Number({ minimum: 0, maximum: 5 }),
    }, { additionalProperties: false })),
    scrollAnimation: Type.Optional(Type.Object({
      from: MotionPoseSchema,
      transition: MotionTransitionSchema,
      animate: AnimateSchema,
      stagger: Type.Number({ minimum: 0, maximum: 5 }),
      /** Plays when the trigger's top crosses this line, percent from the viewport top. */
      at: PercentSchema,
      /** Reverse when scrolled back above the line, and play again. */
      replay: Type.Boolean(),
      /** The layer whose top crosses the line: '' itself, else a section's node id. */
      target: TargetSchema,
    }, { additionalProperties: false })),
    scrollSpeed: Type.Optional(Type.Object({
      /** 1 = moves with the page, above 1 faster, below 1 slower. */
      speed: Type.Number({ minimum: -5, maximum: 5 }),
    }, { additionalProperties: false })),
    scrollTransform: Type.Optional(Type.Object({
      from: MotionPoseSchema,
      to: MotionPoseSchema,
      track: MotionScrollTrackSchema,
      /** Seconds the pose lags behind the scroll (GSAP scrub); 0 follows it exactly. */
      scrub: Type.Number({ minimum: 0, maximum: 5 }),
      ease: EaseSchema,
    }, { additionalProperties: false })),
    pin: Type.Optional(Type.Object({
      /** hold: stay put for `length`; horizontal: slide `move` sideways until its end shows. */
      mode: Type.Union([Type.Literal('hold'), Type.Literal('horizontal')]),
      /** hold only: how long it stays pinned, in percent of the viewport height. */
      length: Type.Number({ minimum: 0, maximum: 2000 }),
      /** horizontal only: the layer that slides; '' = the element's first child. */
      move: TargetSchema,
      scrub: Type.Number({ minimum: 0, maximum: 5 }),
      /** Only pin on screens at least this wide, in px; 0 = always. */
      minWidth: Type.Number({ minimum: 0, maximum: 4000 }),
      /** Class added while pinning is active (horizontal: on the sliding layer's parent). */
      className: Type.String({ pattern: CLASS_NAME_PATTERN }),
    }, { additionalProperties: false })),
    classToggle: Type.Optional(Type.Object({
      className: Type.String({ pattern: CLASS_NAME_PATTERN, minLength: 1 }),
      at: PercentSchema,
      target: TargetSchema,
    }, { additionalProperties: false })),
    hover: Type.Optional(Type.Object({
      to: MotionPoseSchema,
      transition: MotionTransitionSchema,
    }, { additionalProperties: false })),
    press: Type.Optional(Type.Object({
      to: MotionPoseSchema,
      transition: MotionTransitionSchema,
    }, { additionalProperties: false })),
    loop: Type.Optional(Type.Object({
      to: MotionPoseSchema,
      /** Play back to rest instead of jumping (yoyo). */
      mirror: Type.Boolean(),
      transition: MotionTransitionSchema,
    }, { additionalProperties: false })),
    drag: Type.Optional(Type.Object({
      axis: Type.Union([Type.Literal('both'), Type.Literal('x'), Type.Literal('y')]),
      /** Spring back to rest on release. */
      snapBack: Type.Boolean(),
      transition: MotionTransitionSchema,
    }, { additionalProperties: false })),
    ticker: Type.Optional(Type.Object({
      direction: Type.Union([Type.Literal('left'), Type.Literal('right'), Type.Literal('up'), Type.Literal('down')]),
      /** Pixels per second. */
      speed: Type.Number({ minimum: 0, maximum: 2000 }),
      gap: Type.Number({ minimum: 0, maximum: 500 }),
      /** Speed multiplier while hovered: 0 pauses, 1 ignores hover. */
      hoverFactor: Type.Number({ minimum: 0, maximum: 4 }),
    }, { additionalProperties: false })),
    carousel: Type.Optional(Type.Object({
      gap: Type.Number({ minimum: 0, maximum: 500 }),
      align: Type.Union([Type.Literal('start'), Type.Literal('center')]),
      /** Seconds per slide when autoplaying; 0 turns autoplay off. */
      autoplay: Type.Number({ minimum: 0, maximum: 60 }),
    }, { additionalProperties: false })),
    smoothScroll: Type.Optional(Type.Object({
      /** Share of the remaining distance covered per frame (Lenis lerp): lower is smoother. */
      lerp: Type.Number({ minimum: 0.01, maximum: 1 }),
      wheelMultiplier: Type.Number({ minimum: 0.1, maximum: 5 }),
      /** Space kept above an in-page anchor target (fixed header height), px. */
      anchorOffset: Type.Number({ minimum: 0, maximum: 1000 }),
    }, { additionalProperties: false })),
  },
  { additionalProperties: false },
)
export type MotionConfig = Static<typeof MotionConfigSchema>
export type MotionEffectKey = Exclude<keyof MotionConfig, 'origin'>

export const DEFAULT_SPRING: MotionTransition = {
  type: 'spring', duration: 0.6, delay: 0, ease: 'easeOut', stiffness: 300, damping: 30, mass: 1,
}
export const DEFAULT_TWEEN: MotionTransition = {
  type: 'tween', duration: 0.9, delay: 0, ease: 'power3Out', stiffness: 300, damping: 30, mass: 1,
}

/** What a freshly added effect starts with. */
export const DEFAULT_MOTION_EFFECTS: Required<Omit<MotionConfig, 'origin'>> = {
  appear: { from: { opacity: 0, y: 40 }, transition: DEFAULT_SPRING, animate: 'self', stagger: 0.1 },
  scrollAnimation: {
    from: { opacity: 0, y: 36 }, transition: DEFAULT_TWEEN, animate: 'self', stagger: 0.1,
    at: 88, replay: false, target: MOTION_TARGET_SELF,
  },
  scrollSpeed: { speed: 1.2 },
  scrollTransform: {
    from: { opacity: 0, y: 80 }, to: { opacity: 1, y: 0 }, track: DEFAULT_SCROLL_TRACK, scrub: 0, ease: 'linear',
  },
  pin: { mode: 'hold', length: 100, move: MOTION_TARGET_SELF, scrub: 0.6, minWidth: 0, className: '' },
  classToggle: { className: 'on', at: 85, target: MOTION_TARGET_SELF },
  hover: { to: { scale: 1.05 }, transition: DEFAULT_SPRING },
  press: { to: { scale: 0.95 }, transition: DEFAULT_SPRING },
  loop: { to: { rotate: 360 }, mirror: false, transition: { ...DEFAULT_TWEEN, duration: 4, ease: 'linear' } },
  drag: { axis: 'both', snapBack: true, transition: DEFAULT_SPRING },
  ticker: { direction: 'left', speed: 60, gap: 24, hoverFactor: 1 },
  carousel: { gap: 16, align: 'start', autoplay: 0 },
  smoothScroll: { lerp: 0.09, wheelMultiplier: 0.9, anchorOffset: 72 },
}

/** Menu order and labels: Framer's effect menu, then the GSAP / Lenis extras. */
export const MOTION_EFFECTS: ReadonlyArray<{ key: MotionEffectKey; label: string; group?: string; bodyOnly?: boolean }> = [
  { key: 'appear', label: 'Appear' },
  { key: 'hover', label: 'Hover' },
  { key: 'press', label: 'Press' },
  { key: 'loop', label: 'Loop' },
  { key: 'drag', label: 'Drag' },
  { key: 'carousel', label: 'Carousel' },
  { key: 'ticker', label: 'Ticker' },
  { key: 'scrollAnimation', label: 'Scroll animation', group: 'Scroll' },
  { key: 'scrollSpeed', label: 'Scroll speed', group: 'Scroll' },
  { key: 'scrollTransform', label: 'Scroll transform', group: 'Scroll' },
  { key: 'pin', label: 'Pin', group: 'Scroll' },
  { key: 'classToggle', label: 'Class toggle', group: 'Scroll' },
  { key: 'smoothScroll', label: 'Smooth scroll', group: 'Page', bodyOnly: true },
]

/** The node's motion config, or null when it has none (or it is invalid). */
export function readMotion(props: Record<string, unknown>): MotionConfig | null {
  const raw = props[MOTION_PROP_KEY]
  if (raw === undefined || raw === null) return null
  const parsed = safeParseValue(MotionConfigSchema, raw)
  if (!parsed.ok || Object.keys(parsed.value).length === 0) return null
  return parsed.value
}

/**
 * Ids of the nodes that some node's scroll effect refers to. The publisher
 * marks exactly these with `data-motion-section`, so the runtime can find them.
 */
export function motionTargetIds(nodes: Record<string, { props: Record<string, unknown> }>): Set<string> {
  const ids = new Set<string>()
  for (const node of Object.values(nodes)) {
    const motion = readMotion(node.props)
    const refs = [
      motion?.scrollTransform?.track.target,
      motion?.scrollAnimation?.target,
      motion?.classToggle?.target,
      motion?.pin?.move,
    ]
    for (const target of refs) {
      if (target && target !== MOTION_TARGET_PAGE) ids.add(target)
    }
  }
  return ids
}
