/**
 * MotionPanel — the Properties panel's Motion view: Framer-style effects
 * (appear, hover, press, loop, drag, carousel, ticker and the scroll family)
 * with GSAP-grade controls (eases, stagger, split text, scrub, pin, class
 * toggles) attached to the selected element, plus Lenis-style smooth scroll
 * on the page body.
 *
 * Edits the node's `motion` prop (`@core/motion`). Nothing animates on the
 * canvas while editing — like Framer, the canvas shows the resting layout;
 * Preview plays the effects on the canvas element for a few seconds. The
 * publisher compiles the config to a `data-motion` attribute plus the shared
 * motion runtime.
 */
import { useEffect, useId, useRef, type ReactNode } from 'react'
import {
  DEFAULT_MOTION_EFFECTS,
  MOTION_EASES,
  MOTION_EFFECTS,
  MOTION_PROP_KEY,
  createMotionRuntime,
  readMotion,
  MOTION_ORIGINS,
  MOTION_TARGET_PAGE,
  MOTION_TARGET_SELF,
  type MotionAnimateTarget,
  type MotionConfig,
  type MotionEase,
  type MotionScrollOffset,
  type MotionScrollTrack,
  type MotionEffectKey,
  type MotionPose,
  type MotionPoseKey,
  type MotionTransition,
} from '@core/motion'
import { selectActiveCanvasPage, useEditorStore } from '@site/store/store'
import { useDraftValue } from './useDraftValue'
import { registry } from '@core/module-engine'
import { getNodeDisplayName } from '@core/page-tree'
import { findRenderedCanvasNodes } from '@site/canvas/canvasNodeLookup'
import { Button } from '@ui/components/Button'
import { EmptyState } from '@ui/components/EmptyState'
import { Input } from '@ui/components/Input'
import { Select } from '@ui/components/Select'
import { Switch } from '@ui/components/Switch'
import { PlusIcon } from 'pixel-art-icons/icons/plus'
import { TrashSolidIcon } from 'pixel-art-icons/icons/trash-solid'
import { ZapSolidIcon } from 'pixel-art-icons/icons/zap-solid'
import {
  AnimateGlyph,
  EaseGlyph,
  EffectGlyph,
  OriginGlyph,
  PinModeGlyph,
  PosePreview,
  TimingPreview,
  TrackDiagram,
  TransitionTypeGlyph,
} from './MotionGlyphs'
import styles from './MotionPanel.module.css'

const PREVIEW_MS = 4000
const NO_MOTION: MotionConfig = {}

interface MotionPanelProps {
  nodeId: string
  props: Record<string, unknown>
  readOnly: boolean
}

export function MotionPanel({ nodeId, props, readOnly }: MotionPanelProps) {
  const updateNodeProps = useEditorStore((s) => s.updateNodeProps)
  const isBody = useEditorStore((s) => selectActiveCanvasPage(s)?.rootNodeId === nodeId)
  const motion: MotionConfig = readMotion(props) ?? NO_MOTION
  const stopPreview = useRef<(() => void) | null>(null)

  useEffect(() => () => stopPreview.current?.(), [nodeId])

  function setEffect<K extends keyof MotionConfig>(key: K, value: MotionConfig[K] | undefined) {
    const next: MotionConfig = { ...motion }
    if (value === undefined) delete next[key]
    else next[key] = value
    const hasEffect = MOTION_EFFECTS.some((effect) => next[effect.key] !== undefined)
    updateNodeProps(nodeId, { [MOTION_PROP_KEY]: hasEffect ? next : undefined })
  }

  function preview() {
    stopPreview.current?.()
    const cleanups = findRenderedCanvasNodes(nodeId).flatMap(({ element, frame }) => {
      const win = frame.contentWindow
      return win ? [createMotionRuntime(win).mount(element, motion, { preview: true })] : []
    })
    const timer = window.setTimeout(stop, PREVIEW_MS)
    function stop() {
      window.clearTimeout(timer)
      for (const cleanup of cleanups) cleanup()
      stopPreview.current = null
    }
    stopPreview.current = stop
  }

  const active = MOTION_EFFECTS.filter(({ key }) => motion[key] !== undefined)
  const available = MOTION_EFFECTS.filter(({ key, bodyOnly }) => motion[key] === undefined && (!bodyOnly || isBody))

  return (
    <div className={styles.panel} data-testid="motion-panel">
      <div className={styles.scroll}>
        <div className={styles.header}>
          <Select
            fieldSize="sm"
            aria-label="Add effect"
            placeholder="Add effect…"
            value=""
            disabled={readOnly || available.length === 0}
            options={available.map(({ key, label, group }) => ({
              value: key,
              label: group ? `${group}: ${label}` : label,
              icon: <EffectGlyph effect={key} />,
            }))}
            onChange={(event) => {
              const key = MOTION_EFFECTS.find((effect) => effect.key === event.currentTarget.value)?.key
              if (key) setEffect(key, DEFAULT_MOTION_EFFECTS[key])
            }}
          />
          <Button
            variant="secondary"
            size="xs"
            onClick={preview}
            disabled={active.length === 0}
            aria-label="Preview effects on the canvas"
          >
            <ZapSolidIcon size={13} aria-hidden="true" />
            Preview
          </Button>
        </div>

        {active.length === 0 ? (
          <div className={styles.empty}>
            <EmptyState variant="centered" title="No effects" />
            <p className={styles.hint}>
              <PlusIcon size={11} aria-hidden="true" /> Add an effect to animate this element on the published site.
            </p>
          </div>
        ) : (
          <>
          {active.some(({ key }) => key !== 'smoothScroll') && (
            <fieldset className={styles.origin} disabled={readOnly}>
              <SelectField label="Origin" value={motion.origin ?? 'center'}
                options={MOTION_ORIGINS.map((origin) => ({
                  value: origin,
                  label: origin.replace(/\b\w/g, (c) => c.toUpperCase()),
                  icon: <OriginGlyph origin={origin} />,
                }))}
                onChange={(origin) => setEffect('origin', origin === 'center' ? undefined : origin)} />
            </fieldset>
          )}
          {active.map(({ key, label, group }) => (
            <section key={key} className={styles.effect} aria-label={`${label} effect`}>
              <div className={styles.effectHeader}>
                <span className={styles.effectName}>
                  <EffectGlyph effect={key} size="md" />
                  <span className={styles.effectTitle}>{group ? `${group} · ${label}` : label}</span>
                </span>
                <Button
                  variant="ghost"
                  size="xs"
                  aria-label={`Remove ${label} effect`}
                  disabled={readOnly}
                  onClick={() => setEffect(key, undefined)}
                >
                  <TrashSolidIcon size={13} aria-hidden="true" />
                </Button>
              </div>
              <fieldset className={styles.fields} disabled={readOnly}>
                <EffectFields effectKey={key} nodeId={nodeId} motion={motion} setEffect={setEffect} />
              </fieldset>
            </section>
          ))}
          </>
        )}
      </div>
    </div>
  )
}

interface EffectFieldsProps {
  effectKey: MotionEffectKey
  nodeId: string
  motion: MotionConfig
  setEffect: <K extends keyof MotionConfig>(key: K, value: MotionConfig[K] | undefined) => void
}

function EffectFields({ effectKey, nodeId, motion, setEffect }: EffectFieldsProps) {
  switch (effectKey) {
    case 'appear': {
      const value = motion.appear!
      return (
        <>
          <PoseFields title="Initial state" pose={value.from} onChange={(from) => setEffect('appear', { ...value, from })} />
          <EntranceFields animate={value.animate} stagger={value.stagger}
            onChange={(patch) => setEffect('appear', { ...value, ...patch })} />
          <TransitionFields transition={value.transition} onChange={(transition) => setEffect('appear', { ...value, transition })} />
        </>
      )
    }
    case 'scrollAnimation': {
      const value = motion.scrollAnimation!
      return (
        <>
          <PoseFields title="Initial state" pose={value.from} onChange={(from) => setEffect('scrollAnimation', { ...value, from })} />
          <TransitionFields transition={value.transition} onChange={(transition) => setEffect('scrollAnimation', { ...value, transition })} />
          <EntranceFields animate={value.animate} stagger={value.stagger}
            onChange={(patch) => setEffect('scrollAnimation', { ...value, ...patch })} />
          <TargetField label="Trigger" nodeId={nodeId} value={value.target} allowPage={false}
            onChange={(target) => setEffect('scrollAnimation', { ...value, target })} />
          <NumberField label="Starts at" unit="%" min={0} max={100} value={value.at}
            onChange={(at) => setEffect('scrollAnimation', { ...value, at: at ?? 88 })} />
          <p className={styles.hint}>Plays when the trigger&apos;s top crosses this line, measured from the viewport top.</p>
          <ToggleField label="Replay" checked={value.replay} onChange={(replay) => setEffect('scrollAnimation', { ...value, replay })} />
        </>
      )
    }
    case 'scrollSpeed': {
      const value = motion.scrollSpeed!
      return (
        <NumberField label="Speed" min={-5} max={5} step={0.1} value={value.speed}
          onChange={(speed) => setEffect('scrollSpeed', { speed: speed ?? 1 })} />
      )
    }
    case 'scrollTransform': {
      const value = motion.scrollTransform!
      return (
        <>
          <TrackFields nodeId={nodeId} track={value.track}
            onChange={(track) => setEffect('scrollTransform', { ...value, track })} />
          <NumberField label="Scrub" unit="s" min={0} max={5} step={0.1} value={value.scrub}
            onChange={(scrub) => setEffect('scrollTransform', { ...value, scrub: scrub ?? 0 })} />
          <SelectField label="Ease" value={value.ease} options={EASE_OPTIONS}
            onChange={(ease) => setEffect('scrollTransform', { ...value, ease })} />
          <PoseFields title="At start" pose={value.from} onChange={(from) => setEffect('scrollTransform', { ...value, from })} />
          <PoseFields title="At end" pose={value.to} onChange={(to) => setEffect('scrollTransform', { ...value, to })} />
        </>
      )
    }
    case 'hover':
    case 'press': {
      const value = motion[effectKey]!
      return (
        <>
          <PoseFields title={effectKey === 'hover' ? 'While hovering' : 'While pressed'} pose={value.to}
            onChange={(to) => setEffect(effectKey, { ...value, to })} />
          <TransitionFields transition={value.transition} onChange={(transition) => setEffect(effectKey, { ...value, transition })} />
        </>
      )
    }
    case 'loop': {
      const value = motion.loop!
      return (
        <>
          <PoseFields title="Loop to" pose={value.to} onChange={(to) => setEffect('loop', { ...value, to })} />
          <ToggleField label="Mirror" checked={value.mirror} onChange={(mirror) => setEffect('loop', { ...value, mirror })} />
          <TransitionFields transition={value.transition} onChange={(transition) => setEffect('loop', { ...value, transition })} />
        </>
      )
    }
    case 'drag': {
      const value = motion.drag!
      return (
        <>
          <SelectField label="Axis" value={value.axis}
            options={[{ value: 'both', label: 'Both' }, { value: 'x', label: 'Horizontal' }, { value: 'y', label: 'Vertical' }]}
            onChange={(axis) => setEffect('drag', { ...value, axis })} />
          <ToggleField label="Snap back" checked={value.snapBack} onChange={(snapBack) => setEffect('drag', { ...value, snapBack })} />
          {value.snapBack && (
            <TransitionFields transition={value.transition} onChange={(transition) => setEffect('drag', { ...value, transition })} />
          )}
        </>
      )
    }
    case 'ticker': {
      const value = motion.ticker!
      return (
        <>
          <SelectField label="Direction" value={value.direction}
            options={[
              { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' },
              { value: 'up', label: 'Up' }, { value: 'down', label: 'Down' },
            ]}
            onChange={(direction) => setEffect('ticker', { ...value, direction })} />
          <NumberField label="Speed" unit="px/s" min={0} max={2000} value={value.speed}
            onChange={(speed) => setEffect('ticker', { ...value, speed: speed ?? 0 })} />
          <NumberField label="Gap" unit="px" min={0} max={500} value={value.gap}
            onChange={(gap) => setEffect('ticker', { ...value, gap: gap ?? 0 })} />
          <NumberField label="Hover speed" unit="×" min={0} max={4} step={0.1} value={value.hoverFactor}
            onChange={(hoverFactor) => setEffect('ticker', { ...value, hoverFactor: hoverFactor ?? 1 })} />
          <p className={styles.hint}>The element&apos;s children scroll past endlessly. Plays on the published site.</p>
        </>
      )
    }
    case 'carousel': {
      const value = motion.carousel!
      return (
        <>
          <NumberField label="Gap" unit="px" min={0} max={500} value={value.gap}
            onChange={(gap) => setEffect('carousel', { ...value, gap: gap ?? 0 })} />
          <SelectField label="Align" value={value.align}
            options={[{ value: 'start', label: 'Start' }, { value: 'center', label: 'Center' }]}
            onChange={(align) => setEffect('carousel', { ...value, align })} />
          <NumberField label="Autoplay" unit="s" min={0} max={60} step={0.5} value={value.autoplay}
            onChange={(autoplay) => setEffect('carousel', { ...value, autoplay: autoplay ?? 0 })} />
          <p className={styles.hint}>The element&apos;s children become swipeable, snapping slides. Autoplay 0 is off.</p>
        </>
      )
    }
    case 'pin': {
      const value = motion.pin!
      return (
        <>
          <SelectField label="Mode" value={value.mode}
            options={[
              { value: 'hold', label: 'Hold in place', icon: <PinModeGlyph mode="hold" /> },
              { value: 'horizontal', label: 'Horizontal scroll', icon: <PinModeGlyph mode="horizontal" /> },
            ]}
            onChange={(mode) => setEffect('pin', { ...value, mode })} />
          {value.mode === 'hold' ? (
            <NumberField label="Length" unit="vh" min={0} max={2000} value={value.length}
              onChange={(length) => setEffect('pin', { ...value, length: length ?? 100 })} />
          ) : (
            <TargetField label="Slides" nodeId={nodeId} value={value.move} allowPage={false} selfLabel="First child"
              onChange={(move) => setEffect('pin', { ...value, move })} />
          )}
          <NumberField label="Scrub" unit="s" min={0} max={5} step={0.1} value={value.scrub}
            onChange={(scrub) => setEffect('pin', { ...value, scrub: scrub ?? 0 })} />
          <NumberField label="Min width" unit="px" min={0} max={4000} value={value.minWidth}
            onChange={(minWidth) => setEffect('pin', { ...value, minWidth: minWidth ?? 0 })} />
          <ClassField label="Active class" value={value.className} required={false}
            onChange={(className) => setEffect('pin', { ...value, className })} />
          <p className={styles.hint}>
            Sticks to the top while you scroll past. Horizontal slides the chosen layer sideways until its end shows.
            Scroll transforms tracking this element follow the pin&apos;s progress.
          </p>
        </>
      )
    }
    case 'classToggle': {
      const value = motion.classToggle!
      return (
        <>
          <ClassField label="Class" value={value.className} required
            onChange={(className) => setEffect('classToggle', { ...value, className })} />
          <TargetField label="Trigger" nodeId={nodeId} value={value.target} allowPage={false}
            onChange={(target) => setEffect('classToggle', { ...value, target })} />
          <NumberField label="At" unit="%" min={0} max={100} value={value.at}
            onChange={(at) => setEffect('classToggle', { ...value, at: at ?? 85 })} />
          <p className={styles.hint}>Adds the class once the trigger&apos;s top passes this line; removes it when scrolled back.</p>
        </>
      )
    }
    case 'smoothScroll': {
      const value = motion.smoothScroll!
      return (
        <>
          <NumberField label="Smoothness" min={0.01} max={1} step={0.01} value={value.lerp}
            onChange={(lerp) => setEffect('smoothScroll', { ...value, lerp: lerp ?? 0.1 })} />
          <NumberField label="Wheel speed" unit="×" min={0.1} max={5} step={0.1} value={value.wheelMultiplier}
            onChange={(wheelMultiplier) => setEffect('smoothScroll', { ...value, wheelMultiplier: wheelMultiplier ?? 1 })} />
          <NumberField label="Anchor offset" unit="px" min={0} max={1000} value={value.anchorOffset}
            onChange={(anchorOffset) => setEffect('smoothScroll', { ...value, anchorOffset: anchorOffset ?? 0 })} />
          <p className={styles.hint}>
            Eases the whole page toward each wheel step. Lower smoothness glides longer. Off for visitors who prefer reduced motion.
          </p>
        </>
      )
    }
  }
}

const ANIMATE_OPTIONS: ReadonlyArray<{ value: MotionAnimateTarget; label: string; icon: ReactNode }> = [
  { value: 'self', label: 'Element', icon: <AnimateGlyph animate="self" /> },
  { value: 'children', label: 'Each child', icon: <AnimateGlyph animate="children" /> },
  { value: 'words', label: 'Each word', icon: <AnimateGlyph animate="words" /> },
  { value: 'chars', label: 'Each letter', icon: <AnimateGlyph animate="chars" /> },
]

/** What an entrance animates, and the delay between parts (GSAP stagger / SplitText). */
function EntranceFields({ animate, stagger, onChange }: {
  animate: MotionAnimateTarget
  stagger: number
  onChange: (patch: { animate?: MotionAnimateTarget; stagger?: number }) => void
}) {
  return (
    <>
      <SelectField label="Animate" value={animate} options={ANIMATE_OPTIONS} onChange={(next) => onChange({ animate: next })} />
      {animate !== 'self' && (
        <NumberField label="Stagger" unit="s" min={0} max={5} step={0.02} value={stagger}
          onChange={(next) => onChange({ stagger: next ?? 0 })} />
      )}
    </>
  )
}

const CLASS_NAME = /^-?[_a-zA-Z][_a-zA-Z0-9-]{0,63}$/

/** A CSS class name input, committed on blur; an invalid name reverts. */
function ClassField({ label, value, required, onChange }: { label: string; value: string; required: boolean; onChange: (v: string) => void }) {
  const id = useId()
  return (
    <label className={styles.field} htmlFor={id}>
      <span className={styles.fieldLabel}>{label}</span>
      <Input id={id} key={value} fieldSize="sm" defaultValue={value} placeholder={required ? 'on' : 'none'}
        onBlur={(event) => {
          const next = event.currentTarget.value.trim()
          if (next === value) return
          if ((next === '' && !required) || CLASS_NAME.test(next)) onChange(next)
          else event.currentTarget.value = value
        }} />
    </label>
  )
}

/** Which element a scroll effect follows, and where its progress starts and ends. */
function TrackFields({ nodeId, track, onChange }: { nodeId: string; track: MotionScrollTrack; onChange: (t: MotionScrollTrack) => void }) {
  const isPage = track.target === MOTION_TARGET_PAGE
  return (
    <div className={styles.group}>
      <span className={styles.groupTitle}>Scroll</span>
      <TargetField label="Track" nodeId={nodeId} value={track.target} allowPage
        onChange={(target) => onChange({ ...track, target })} />
      {!isPage && (
        <>
          <OffsetField label="Start" offset={track.start} onChange={(start) => onChange({ ...track, start })} />
          <OffsetField label="End" offset={track.end} onChange={(end) => onChange({ ...track, end })} />
          <TrackDiagram track={track} />
        </>
      )}
    </div>
  )
}

/** "<target %> meets <viewport %>" — one scroll offset (GSAP's "top 80%"), 0 = top, 100 = bottom. */
function OffsetField({ label, offset, onChange }: { label: string; offset: MotionScrollOffset; onChange: (o: MotionScrollOffset) => void }) {
  const clamp = (raw: string) => Math.min(100, Math.max(0, Number(raw) || 0))
  const draft = useDraftValue(offset, onChange)
  const shown = draft.value
  return (
    <div className={styles.field}>
      <span className={styles.fieldLabel}>{label}</span>
      <div className={styles.offset}>
        <Input type="number" fieldSize="sm" unit="%" min={0} max={100} aria-label={`${label}: point on target`}
          value={shown.element} onBlur={draft.flush}
          onChange={(event) => draft.change({ ...shown, element: clamp(event.currentTarget.value) })} />
        <span className={styles.offsetJoin}>meets viewport</span>
        <Input type="number" fieldSize="sm" unit="%" min={0} max={100} aria-label={`${label}: point on viewport`}
          value={shown.viewport} onBlur={draft.flush}
          onChange={(event) => draft.change({ ...shown, viewport: clamp(event.currentTarget.value) })} />
      </div>
    </div>
  )
}

/**
 * Pick the element a scroll effect follows: this element, the whole page, or
 * any other layer of the page (a section), listed in layer order.
 */
function TargetField({ label, nodeId, value, allowPage, selfLabel = 'This element', onChange }: {
  label: string
  nodeId: string
  value: string
  allowPage: boolean
  selfLabel?: string
  onChange: (target: string) => void
}) {
  const id = useId()
  const page = useEditorStore(selectActiveCanvasPage)
  const visualComponents = useEditorStore((s) => s.site?.visualComponents)
  const options: Array<{ value: string; label: string }> = [{ value: MOTION_TARGET_SELF, label: selfLabel }]
  if (allowPage) options.push({ value: MOTION_TARGET_PAGE, label: 'Page scroll' })
  if (page) {
    const walk = (id: string, depth: number) => {
      const node = page.nodes[id]
      if (!node) return
      if (depth > 0 && id !== nodeId) {
        const name = getNodeDisplayName(node, registry.get(node.moduleId), visualComponents)
        options.push({ value: id, label: `${'\u2003'.repeat(depth - 1)}${name}` })
      }
      for (const child of node.children) walk(child, depth + 1)
    }
    walk(page.rootNodeId, 0)
  }
  // A target that was deleted still shows, so the author can see and fix it.
  if (!options.some((option) => option.value === value)) options.push({ value, label: 'Missing layer' })
  return (
    <div className={styles.field}>
      <label className={styles.fieldLabel} htmlFor={id}>{label}</label>
      <Select id={id} fieldSize="sm" value={value} options={options} searchable
        onChange={(event) => onChange(event.currentTarget.value)} />
    </div>
  )
}

const POSE_FIELDS: ReadonlyArray<{ key: MotionPoseKey; label: string; unit?: string; min?: number; max?: number; step?: number }> = [
  { key: 'opacity', label: 'Opacity', min: 0, max: 1, step: 0.05 },
  { key: 'scale', label: 'Scale', min: 0, step: 0.05 },
  { key: 'x', label: 'Offset X', unit: 'px' },
  { key: 'y', label: 'Offset Y', unit: 'px' },
  { key: 'rotate', label: 'Rotate', unit: '°' },
  { key: 'blur', label: 'Blur', unit: 'px', min: 0 },
  { key: 'scaleX', label: 'Scale X', min: 0, step: 0.05 },
  { key: 'scaleY', label: 'Scale Y', min: 0, step: 0.05 },
  { key: 'clipTop', label: 'Clip top', unit: '%', min: 0, max: 100 },
  { key: 'clipBottom', label: 'Clip bottom', unit: '%', min: 0, max: 100 },
  { key: 'clipLeft', label: 'Clip left', unit: '%', min: 0, max: 100 },
  { key: 'clipRight', label: 'Clip right', unit: '%', min: 0, max: 100 },
  { key: 'draw', label: 'Draw (SVG)', min: 0, max: 1, step: 0.05 },
]

function PoseFields({ title, pose, onChange }: { title: string; pose: MotionPose; onChange: (pose: MotionPose) => void }) {
  return (
    <div className={styles.group}>
      <div className={styles.groupHeader}>
        <span className={styles.groupTitle}>{title}</span>
        <PosePreview pose={pose} />
      </div>
      <div className={styles.poseGrid}>
        {POSE_FIELDS.map(({ key, label, unit, min, max, step }) => (
          <NumberField
            key={key}
            label={label}
            unit={unit}
            min={min}
            max={max}
            step={step}
            value={pose[key]}
            placeholder="–"
            onChange={(next) => {
              const updated = { ...pose }
              if (next === undefined) delete updated[key]
              else updated[key] = next
              onChange(updated)
            }}
          />
        ))}
      </div>
    </div>
  )
}

const CSS_EASE_LABELS: Record<string, string> = {
  linear: 'Linear', ease: 'Ease', easeIn: 'Ease in', easeOut: 'Ease out', easeInOut: 'Ease in out',
}
const EASE_SUFFIX_LABELS: Record<string, string> = { In: 'in', Out: 'out', InOut: 'in out' }

/** "power3Out" → "Power 3 out"; GSAP's names, made readable. */
function easeLabel(ease: MotionEase): string {
  if (CSS_EASE_LABELS[ease]) return CSS_EASE_LABELS[ease]
  const match = /^([a-z]+)(\d?)(InOut|In|Out)$/.exec(ease)
  if (!match) return ease
  const family = match[1][0].toUpperCase() + match[1].slice(1)
  return `${family}${match[2] ? ` ${match[2]}` : ''} ${EASE_SUFFIX_LABELS[match[3]]}`
}
const EASE_OPTIONS = MOTION_EASES.map((ease) => ({ value: ease, label: easeLabel(ease), icon: <EaseGlyph ease={ease} /> }))

function TransitionFields({ transition, onChange }: { transition: MotionTransition; onChange: (t: MotionTransition) => void }) {
  const set = (patch: Partial<MotionTransition>) => onChange({ ...transition, ...patch })
  return (
    <div className={styles.group}>
      <span className={styles.groupTitle}>Transition</span>
      <SelectField label="Type" value={transition.type}
        options={[
          { value: 'spring', label: 'Spring', icon: <TransitionTypeGlyph type="spring" /> },
          { value: 'tween', label: 'Tween', icon: <TransitionTypeGlyph type="tween" /> },
        ]}
        onChange={(type) => set({ type })} />
      {transition.type === 'spring' ? (
        <>
          <NumberField label="Stiffness" min={1} max={2000} value={transition.stiffness}
            onChange={(stiffness) => set({ stiffness: stiffness ?? 300 })} />
          <NumberField label="Damping" min={0} max={200} value={transition.damping}
            onChange={(damping) => set({ damping: damping ?? 30 })} />
          <NumberField label="Mass" min={0.1} max={20} step={0.1} value={transition.mass}
            onChange={(mass) => set({ mass: mass ?? 1 })} />
        </>
      ) : (
        <>
          <NumberField label="Duration" unit="s" min={0} max={60} step={0.1} value={transition.duration}
            onChange={(duration) => set({ duration: duration ?? 0.6 })} />
          <SelectField label="Ease" value={transition.ease}
            options={EASE_OPTIONS}
            onChange={(ease) => set({ ease })} />
        </>
      )}
      <NumberField label="Delay" unit="s" min={0} max={60} step={0.1} value={transition.delay}
        onChange={(delay) => set({ delay: delay ?? 0 })} />
      <TimingPreview transition={transition} />
    </div>
  )
}

interface NumberFieldProps {
  label: string
  value: number | undefined
  onChange: (value: number | undefined) => void
  unit?: string
  min?: number
  max?: number
  step?: number
  placeholder?: string
}

/** A labelled number input. Empty commits `undefined`; values clamp to the schema's range. */
function NumberField({ label, value, onChange, unit, min, max, step = 1, placeholder }: NumberFieldProps) {
  const id = useId()
  const draft = useDraftValue(value, onChange)
  return (
    <label className={styles.field} htmlFor={id}>
      <span className={styles.fieldLabel}>{label}</span>
      <Input
        id={id}
        type="number"
        fieldSize="sm"
        unit={unit}
        min={min}
        max={max}
        step={step}
        placeholder={placeholder}
        value={draft.value ?? ''}
        onBlur={draft.flush}
        onChange={(event) => {
          const raw = event.currentTarget.value
          if (raw === '') return draft.change(undefined)
          const parsed = Number(raw)
          if (!Number.isFinite(parsed)) return
          draft.change(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, parsed)))
        }}
      />
    </label>
  )
}

function SelectField<T extends string>({ label, value, options, onChange }: {
  label: string
  value: T
  options: ReadonlyArray<{ value: T; label: string; icon?: ReactNode }>
  onChange: (value: T) => void
}) {
  const id = useId()
  return (
    <div className={styles.field}>
      <label className={styles.fieldLabel} htmlFor={id}>{label}</label>
      <Select
        id={id}
        fieldSize="sm"
        value={value}
        options={[...options]}
        onChange={(event) => {
          const next = options.find((option) => option.value === event.currentTarget.value)
          if (next) onChange(next.value)
        }}
      />
    </div>
  )
}

function ToggleField({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  const id = useId()
  return (
    <div className={styles.field}>
      <label className={styles.fieldLabel} htmlFor={id}>{label}</label>
      <Switch id={id} switchSize="sm" checked={checked} onCheckedChange={onChange} />
    </div>
  )
}
