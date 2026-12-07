/**
 * MotionGlyphs — small looping illustrations for the Motion view: one per
 * effect (in the Add-effect menu and on each effect's header) and one per
 * setting that is easier seen than read (eases, spring/tween timing, the
 * scroll track, what an entrance animates, pin mode, origin, and a live
 * preview of a pose).
 *
 * Pure presentation: CSS keyframes for the effect loops, inline SVG plotted
 * from the runtime's own ease functions for curves. Everything rests still
 * under `prefers-reduced-motion: reduce`.
 *
 * The SVGs here plot data (ease curves, track geometry); they are not icons.
 */
// allowed: non-icon SVG (geometric overlay)
import type { CSSProperties } from 'react'
import {
  createMotionEases,
  type MotionAnimateTarget,
  type MotionEase,
  type MotionEffectKey,
  type MotionPose,
  type MotionScrollTrack,
  type MotionTransition,
} from '@core/motion'
import { cn } from '@ui/cn'
import styles from './MotionGlyphs.module.css'

type GlyphSize = 'sm' | 'md'

const EASES = createMotionEases()

/** A looping miniature of what an effect does. */
export function EffectGlyph({ effect, size = 'sm' }: { effect: MotionEffectKey; size?: GlyphSize }) {
  return (
    <span className={cn(styles.stage, styles[size], styles[effect])} aria-hidden="true">
      {GLYPH_PARTS[effect]}
    </span>
  )
}

const block = <span className={styles.block} />
const GLYPH_PARTS: Record<MotionEffectKey, React.ReactNode> = {
  appear: block,
  hover: <>{block}<span className={styles.cursor} /></>,
  press: <>{block}<span className={styles.cursor} /></>,
  loop: block,
  drag: <>{block}<span className={styles.cursor} /></>,
  carousel: <><span className={styles.card} /><span className={styles.card} /><span className={styles.card} /></>,
  ticker: <span className={styles.row}><i /><i /><i /><i /><i /><i /></span>,
  scrollAnimation: <><span className={styles.line} />{block}</>,
  scrollSpeed: <><span className={cn(styles.block, styles.slow)} /><span className={cn(styles.block, styles.fast)} /></>,
  scrollTransform: <><span className={styles.thumb} />{block}</>,
  pin: <><span className={styles.row}><i /><i /><i /><i /><i /><i /></span>{block}</>,
  classToggle: <><span className={styles.line} />{block}</>,
  smoothScroll: <><span className={styles.page}><i /><i /><i /><i /></span><span className={styles.thumb} /></>,
}

// ---- curves ----------------------------------------------------------------

/** Samples of a timing function over [0, 1]. */
function sample(fn: (t: number) => number, count = 32): number[] {
  return Array.from({ length: count + 1 }, (_, i) => fn(i / count))
}

/** Samples of a spring from 0 to 1, and how long it takes to settle. */
function springSamples(transition: MotionTransition): { samples: number[]; seconds: number } {
  const dt = 1 / 120
  const values: number[] = []
  let x = 0
  let v = 0
  for (let i = 0; i < 120 * 4; i++) {
    const accel = (-transition.stiffness * (x - 1) - transition.damping * v) / transition.mass
    v += accel * dt
    x += v * dt
    values.push(x)
    if (i > 10 && Math.abs(x - 1) < 0.002 && Math.abs(v) < 0.02) break
  }
  const step = Math.max(1, Math.floor(values.length / 32))
  const samples = [0, ...values.filter((_, i) => i % step === 0), 1]
  return { samples, seconds: values.length * dt }
}

/** The SVG path of samples in a w×h box, leaving room above and below for overshoot. */
function curvePath(samples: number[], w: number, h: number): string {
  const min = Math.min(0, ...samples)
  const max = Math.max(1, ...samples)
  const y = (v: number) => h - ((v - min) / (max - min)) * h
  return samples.map((v, i) => `${i === 0 ? 'M' : 'L'}${((i / (samples.length - 1)) * w).toFixed(2)} ${y(v).toFixed(2)}`).join('')
}

function Curve({ samples, size }: { samples: number[]; size: GlyphSize }) {
  const [w, h] = size === 'sm' ? [22, 16] : [64, 40]
  const pad = size === 'sm' ? 3 : 5
  return (
    <svg className={cn(styles.curve, styles[`curve-${size}`])} viewBox={`${-pad} ${-pad} ${w + pad * 2} ${h + pad * 2}`} aria-hidden="true">
      <path d={curvePath(samples, w, h)} />
    </svg>
  )
}

/** A static ease curve: the icon for each ease option. */
export function EaseGlyph({ ease }: { ease: MotionEase }) {
  return <Curve samples={sample(EASES[ease] ?? EASES.linear)} size="sm" />
}

/** The icon for each transition type. */
export function TransitionTypeGlyph({ type }: { type: MotionTransition['type'] }) {
  const samples = type === 'spring'
    ? springSamples({ type, duration: 0, delay: 0, ease: 'linear', stiffness: 300, damping: 18, mass: 1 }).samples
    : sample(EASES.easeInOut)
  return <Curve samples={samples} size="sm" />
}

/**
 * How a transition moves over time: its curve, and a dot that travels with
 * exactly that timing (a CSS `linear()` easing sampled from the curve) for
 * the transition's real duration.
 */
export function TimingPreview({ transition }: { transition: MotionTransition }) {
  const spring = transition.type === 'spring' ? springSamples(transition) : null
  const samples = spring?.samples ?? sample(EASES[transition.ease] ?? EASES.linear)
  const seconds = Math.max(0.15, spring?.seconds ?? transition.duration)
  const style = {
    '--timing': `linear(${samples.map((v) => v.toFixed(3)).join(', ')})`,
    '--duration': `${seconds.toFixed(2)}s`,
  } as CSSProperties
  return (
    <div className={styles.timing} style={style} aria-hidden="true">
      <Curve samples={samples} size="md" />
      <span className={styles.track}><span className={styles.dot} /></span>
    </div>
  )
}

// ---- settings --------------------------------------------------------------

/** Parts an entrance animates: one block, each child, each word, each letter. */
export function AnimateGlyph({ animate }: { animate: MotionAnimateTarget }) {
  const parts = { self: 1, children: 3, words: 3, chars: 4 }[animate]
  return (
    <span className={cn(styles.parts, styles[`parts-${animate}`])} aria-hidden="true">
      {Array.from({ length: parts }, (_, i) => <i key={i} />)}
    </span>
  )
}

export function PinModeGlyph({ mode }: { mode: 'hold' | 'horizontal' }) {
  return (
    <span className={cn(styles.stage, styles.sm, styles.pin, mode === 'horizontal' && styles.pinHorizontal)} aria-hidden="true">
      {mode === 'horizontal' ? <span className={styles.row}><i /><i /><i /><i /><i /><i /></span> : block}
    </span>
  )
}

const ORIGIN_CELLS = ['top left', 'top', 'top right', 'left', 'center', 'right', 'bottom left', 'bottom', 'bottom right']

/** A 3×3 grid with the transform origin marked. */
export function OriginGlyph({ origin }: { origin: string }) {
  return (
    <span className={styles.origin} aria-hidden="true">
      {ORIGIN_CELLS.map((cell) => <i key={cell} className={cell === origin ? styles.originOn : undefined} />)}
    </span>
  )
}

/**
 * Start and End of a scroll track, drawn: the viewport as a frame with its
 * line, and the target placed so its own line meets it.
 */
export function TrackDiagram({ track }: { track: MotionScrollTrack }) {
  return (
    <div className={styles.trackDiagram} aria-hidden="true">
      <TrackFrame label="Start" offset={track.start} />
      <TrackFrame label="End" offset={track.end} />
    </div>
  )
}

function TrackFrame({ label, offset }: { label: string; offset: MotionScrollTrack['start'] }) {
  // Viewport 40 tall; the target is 24 tall, positioned so its line meets the viewport's.
  const viewportY = 8 + (offset.viewport / 100) * 40
  const targetTop = viewportY - (offset.element / 100) * 24
  return (
    <figure className={styles.trackFrame}>
      <svg viewBox="0 0 48 56" className={styles.trackSvg}>
        <rect className={styles.target} x="14" y={targetTop} width="20" height="24" rx="2" />
        <rect className={styles.viewport} x="4" y="8" width="40" height="40" rx="3" />
        <line className={styles.meet} x1="0" x2="48" y1={viewportY} y2={viewportY} />
      </svg>
      <figcaption>{label}</figcaption>
    </figure>
  )
}

const POSE_SCALE = 0.2

/** The element going between rest and a pose, scaled down to fit. */
export function PosePreview({ pose }: { pose: MotionPose }) {
  const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v))
  const scale = pose.scale ?? 1
  const style = {
    '--pose-x': `${clamp((pose.x ?? 0) * POSE_SCALE, 18)}px`,
    '--pose-y': `${clamp((pose.y ?? 0) * POSE_SCALE, 11)}px`,
    '--pose-sx': `${scale * (pose.scaleX ?? 1)}`,
    '--pose-sy': `${scale * (pose.scaleY ?? 1)}`,
    '--pose-rotate': `${pose.rotate ?? 0}deg`,
    '--pose-opacity': `${Math.max(0.08, pose.opacity ?? 1)}`,
    '--pose-blur': `${(pose.blur ?? 0) * 0.3}px`,
    '--pose-clip': `inset(${pose.clipTop ?? 0}% ${pose.clipRight ?? 0}% ${pose.clipBottom ?? 0}% ${pose.clipLeft ?? 0}%)`,
  } as CSSProperties
  return (
    <span className={cn(styles.stage, styles.md, styles.pose)} style={style} aria-hidden="true">
      {block}
    </span>
  )
}
