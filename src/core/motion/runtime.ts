/**
 * The motion runtime: a dependency-free animation engine that plays the
 * effects described by a `MotionConfig` — Framer's effects with GSAP-grade
 * controls (eases, stagger, split text, scrub, pin) and Lenis-style smooth
 * scrolling.
 *
 * Two consumers, one implementation:
 *  - published pages: `motionRuntimeScript()` serialises the engine (`motionEngine`)
 *    with `Function.prototype.toString` and calls `mountAll(document)`, which
 *    reads every `[data-motion]` attribute the publisher emitted.
 *  - the editor canvas: the Motion view's Preview button calls
 *    `createMotionRuntime(frameWindow).mount(element, config, { preview })`.
 *
 * Because it is serialised, `motionEngine` MUST stay self-contained (its
 * helpers — eases, split text, ticker, carousel — come in as a parameter,
 * see `./helpers`):
 * no imports, no references to anything outside its own body (type-only
 * references are erased and fine). `motion.test.ts` evaluates the serialised
 * script to keep that honest.
 *
 * Model: each animated element has one state holding named channels, each a
 * pose (opacity, x, y, scale, scaleX, scaleY, rotate, blur, clip insets,
 * draw). Channels compose — offsets and clips add, scales, opacity and draw
 * multiply — and the result is written to the individual `translate` /
 * `scale` / `rotate` CSS properties, so an author's own `transform` still
 * applies. Only the properties the config touches are ever written. Layout
 * effects (ticker, carousel, pin) and smooth scroll run as per-frame hooks.
 */

import type { MotionConfig } from './motion'
import { motionHelpers, motionHelpersSource, type Ease, type MotionHelpers } from './helpers'

interface MountOptions {
  /**
   * Editor preview: play entrance effects immediately, and skip what
   * re-parents or adds DOM the canvas's React tree owns (ticker, split text,
   * pin) or takes over the page (smooth scroll).
   */
  preview?: boolean
}

export interface MotionRuntime {
  mount(element: HTMLElement, config: MotionConfig, options?: MountOptions): () => void
  mountAll(root: ParentNode): void
}

/** The engine for a window: what the editor canvas uses. */
export function createMotionRuntime(host: Window): MotionRuntime {
  return motionEngine(host, motionHelpers())
}

/** The engine itself. Serialised into the published script, so self-contained: helpers come in as a parameter. */
function motionEngine(host: Window, helpers: MotionHelpers): MotionRuntime {
  // A canvas frame's window: its constructors (IntersectionObserver, Element)
  // are the frame's own, not the admin document's.
  const win = host as Window & typeof globalThis
  type Pose = Record<string, number>
  type PartialPose = Record<string, number | undefined>
  type Transition = NonNullable<MotionConfig['hover']>['transition']
  interface Anim {
    from: Pose
    to: Pose
    transition: Transition
    start: number
    onDone?: () => void
  }
  interface Channel {
    pose: Pose
    velocity: Pose
    anim: Anim | null
  }
  interface ElementState {
    element: HTMLElement
    channels: Record<string, Channel>
    used: Record<string, boolean>
    savedStyle: string | null
    lastY: number
  }
  /** Per-frame work. Returns true while it still needs frames. */
  type Hook = (dt: number) => boolean

  const doc = win.document
  const KEYS = [
    'opacity', 'x', 'y', 'scale', 'scaleX', 'scaleY', 'rotate', 'blur',
    'clipTop', 'clipRight', 'clipBottom', 'clipLeft', 'draw',
  ]
  const MULTIPLY: Record<string, boolean> = { opacity: true, scale: true, scaleX: true, scaleY: true, draw: true }
  const IDENTITY: Pose = {}
  for (const key of KEYS) IDENTITY[key] = MULTIPLY[key] ? 1 : 0

  const EASES = helpers.eases
  const easeOf = (name: string | undefined): Ease => EASES[name ?? 'linear'] ?? EASES.linear

  // ---- engine --------------------------------------------------------------

  const states = new Map<HTMLElement, ElementState>()
  const hooks = new Set<Hook>()
  /** Progress (0–1) of every pinned element, so a scroll transform can follow a pin. */
  const pinProgress = new Map<HTMLElement, number>()
  let frame = 0
  let lastTick = 0

  function fullPose(partial: PartialPose | undefined): Pose {
    const pose: Pose = { ...IDENTITY }
    if (partial) for (const key of KEYS) if (typeof partial[key] === 'number') pose[key] = partial[key] as number
    return pose
  }

  function newChannel(pose: Pose = { ...IDENTITY }): Channel {
    const velocity: Pose = {}
    for (const key of KEYS) velocity[key] = 0
    return { pose, velocity, anim: null }
  }

  function stateFor(element: HTMLElement): ElementState {
    let state = states.get(element)
    if (!state) {
      state = { element, channels: {}, used: {}, savedStyle: element.getAttribute('style'), lastY: 0 }
      states.set(element, state)
    }
    return state
  }

  function dropState(state: ElementState) {
    states.delete(state.element)
    if (state.savedStyle === null) state.element.removeAttribute('style')
    else state.element.setAttribute('style', state.savedStyle)
  }

  function markUsed(used: Record<string, boolean>, pose: PartialPose | undefined) {
    if (pose) for (const key of KEYS) if (typeof pose[key] === 'number') used[key] = true
  }

  function animate(channel: Channel, to: Pose, transition: Transition, onDone?: () => void, extraDelay = 0) {
    channel.anim = {
      from: { ...channel.pose },
      to,
      transition,
      start: win.performance.now() + (transition.delay + extraDelay) * 1000,
      onDone,
    }
    schedule()
  }

  /** Advance one channel's animation. Returns true while it is still moving. */
  function step(channel: Channel, now: number, dt: number): boolean {
    const anim = channel.anim
    if (!anim) return false
    if (now < anim.start) return true
    const { transition, to } = anim
    let done = true
    if (transition.type === 'tween') {
      const length = transition.duration * 1000
      const progress = length <= 0 ? 1 : Math.min(1, (now - anim.start) / length)
      const eased = easeOf(transition.ease)(progress)
      for (const key of KEYS) channel.pose[key] = anim.from[key] + (to[key] - anim.from[key]) * eased
      done = progress >= 1
    } else {
      // Semi-implicit Euler in small substeps: stable for stiff springs.
      const steps = Math.max(1, Math.ceil(dt / (1 / 240)))
      const h = dt / steps
      for (const key of KEYS) {
        let x = channel.pose[key]
        let v = channel.velocity[key]
        if (x === to[key] && v === 0) continue
        for (let i = 0; i < steps; i++) {
          const accel = (-transition.stiffness * (x - to[key]) - transition.damping * v) / transition.mass
          v += accel * h
          x += v * h
        }
        const eps = MULTIPLY[key] ? 0.001 : 0.05
        if (Math.abs(x - to[key]) < eps && Math.abs(v) < eps * 10) {
          x = to[key]
          v = 0
        } else {
          done = false
        }
        channel.pose[key] = x
        channel.velocity[key] = v
      }
    }
    if (done) {
      channel.anim = null
      anim.onDone?.()
      return channel.anim !== null
    }
    return true
  }

  function render(state: ElementState) {
    const total: Pose = { ...IDENTITY }
    for (const channel of Object.values(state.channels)) {
      for (const key of KEYS) {
        if (MULTIPLY[key]) total[key] *= channel.pose[key]
        else total[key] += channel.pose[key]
      }
    }
    const style = state.element.style
    const { used } = state
    if (used.x || used.y) style.translate = `${total.x}px ${total.y}px`
    if (used.scale || used.scaleX || used.scaleY) {
      const sx = total.scale * total.scaleX
      const sy = total.scale * total.scaleY
      style.scale = sx === sy ? `${sx}` : `${sx} ${sy}`
    }
    if (used.rotate) style.rotate = `${total.rotate}deg`
    if (used.opacity) style.opacity = String(Math.max(0, Math.min(1, total.opacity)))
    if (used.blur) style.filter = total.blur > 0 ? `blur(${total.blur}px)` : ''
    if (used.clipTop || used.clipRight || used.clipBottom || used.clipLeft) {
      style.clipPath = `inset(${total.clipTop}% ${total.clipRight}% ${total.clipBottom}% ${total.clipLeft}%)`
    }
    if (used.draw) {
      const shape = state.element as unknown as SVGGeometryElement
      if (typeof shape.getTotalLength === 'function') {
        const length = shape.getTotalLength()
        style.strokeDasharray = `${length}`
        style.strokeDashoffset = `${length * (1 - Math.max(0, Math.min(1, total.draw)))}`
      }
    }
    state.lastY = total.y
  }

  function tick(now: number) {
    frame = 0
    const dt = Math.min(0.064, lastTick ? (now - lastTick) / 1000 : 1 / 60)
    lastTick = now
    let moving = false
    for (const hook of hooks) if (hook(dt)) moving = true
    for (const state of states.values()) {
      for (const channel of Object.values(state.channels)) {
        if (step(channel, now, dt)) moving = true
      }
      render(state)
    }
    if (moving) schedule()
    else lastTick = 0
  }

  function schedule() {
    if (!frame) frame = win.requestAnimationFrame(tick)
  }

  /** Move `current` toward `target` with a lag of roughly `seconds` (GSAP scrub). */
  function follow(current: number, target: number, seconds: number, dt: number): number {
    if (seconds <= 0) return target
    const next = current + (target - current) * (1 - Math.exp(-dt / (seconds / 4)))
    return Math.abs(next - target) < 0.0005 ? target : next
  }

  // ---- targets and scroll measurement ---------------------------------------

  /** The element a scroll effect refers to: itself, or a marked section. */
  function resolveTarget(element: HTMLElement, target: string | undefined): HTMLElement {
    if (!target || target === 'page') return element
    // Published pages mark sections; the editor canvas carries node ids.
    return doc.querySelector<HTMLElement>(`[data-motion-section="${target}"],[data-node-id="${target}"]`) ?? element
  }

  type Offset = { element: number; viewport: number }
  type Track = { target: string; start: Offset; end: Offset }

  /**
   * Scroll progress (0–1) of a track. Each offset is reached at the scroll
   * distance where the target's line meets the viewport's line; progress is
   * where the current position sits between the two. A pinned target reports
   * its pin progress instead, since it does not move while pinned.
   */
  function trackProgress(element: HTMLElement, track: Track, ownY: number): number {
    if (track.target === 'page') {
      const max = doc.documentElement.scrollHeight - win.innerHeight
      return max > 0 ? Math.max(0, Math.min(1, win.scrollY / max)) : 0
    }
    const target = resolveTarget(element, track.target)
    const pinned = pinProgress.get(target)
    if (pinned !== undefined) return pinned
    const rect = target.getBoundingClientRect()
    // Measure the element itself where it would sit without our own offset.
    const top = rect.top - (target === element ? ownY : 0)
    const viewport = win.innerHeight
    const distance = (offset: Offset) => top + (offset.element / 100) * rect.height - (offset.viewport / 100) * viewport
    const start = distance(track.start)
    const end = distance(track.end)
    if (start === end) return start <= 0 ? 1 : 0
    return Math.max(0, Math.min(1, start / (start - end)))
  }

  /**
   * Watch a trigger line (GSAP "top <at>%"): `onEnter` when the target's top
   * crosses above it, `onLeaveBack` when it goes back below.
   */
  function watchLine(target: HTMLElement, at: number, onEnter: () => void, onLeaveBack: () => void): () => void {
    if (!('IntersectionObserver' in win)) {
      onEnter()
      return () => {}
    }
    const observer = new win.IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) onEnter()
        else if (entry.boundingClientRect.top > (entry.rootBounds?.bottom ?? win.innerHeight)) onLeaveBack()
      }
    }, { rootMargin: `0px 0px -${100 - at}% 0px`, threshold: 0 })
    observer.observe(target)
    return () => observer.disconnect()
  }


  // ---- mount ---------------------------------------------------------------

  function mount(element: HTMLElement, config: MotionConfig, options: MountOptions = {}): () => void {
    const own = stateFor(element)
    const channels = own.channels
    const used = own.used
    const cleanups: Array<() => void> = []
    const addedChannels: string[] = []
    const partStates: ElementState[] = []
    const listen = (target: EventTarget, type: string, handler: (event: Event) => void, opts?: AddEventListenerOptions | boolean) => {
      target.addEventListener(type, handler, opts)
      cleanups.push(() => target.removeEventListener(type, handler, opts))
    }
    const addChannel = (name: string, pose?: Pose) => {
      addedChannels.push(name)
      return (channels[name] = newChannel(pose))
    }
    const addHook = (hook: Hook) => {
      hooks.add(hook)
      cleanups.push(() => hooks.delete(hook))
    }
    const layout = { win, listen, addHook, cleanups }
    if (config.origin) element.style.transformOrigin = config.origin

    const { appear, scrollAnimation, scrollSpeed, scrollTransform, pin, classToggle, hover, press, loop, drag, ticker, carousel, smoothScroll } = config

    /**
     * An entrance (appear / scroll animation): every part starts at `from`;
     * `play` animates part i to rest after i × stagger, `reset` snaps back.
     */
    function entrance(name: string, effect: NonNullable<MotionConfig['appear']>) {
      let parts: HTMLElement[] = [element]
      if (!options.preview && (effect.animate === 'words' || effect.animate === 'chars')) {
        parts = helpers.splitText(doc, element, effect.animate)
      } else if (effect.animate === 'children') {
        parts = Array.from(element.children) as HTMLElement[]
      }
      const from = fullPose(effect.from)
      const partChannels = parts.map((part) => {
        if (part === element) {
          markUsed(used, effect.from)
          return addChannel(name, { ...from })
        }
        const state = stateFor(part)
        partStates.push(state)
        markUsed(state.used, effect.from)
        return (state.channels[name] = newChannel({ ...from }))
      })
      return {
        play: () => partChannels.forEach((channel, i) =>
          animate(channel, { ...IDENTITY }, effect.transition, undefined, i * effect.stagger)),
        reset: () => {
          for (const channel of partChannels) {
            channel.anim = null
            channel.pose = { ...from }
          }
          schedule()
        },
      }
    }

    if (appear) entrance('appear', appear).play()

    if (scrollAnimation) {
      const { play, reset } = entrance('scrollAnimation', scrollAnimation)
      if (options.preview) {
        play()
      } else {
        let played = false
        cleanups.push(watchLine(resolveTarget(element, scrollAnimation.target), scrollAnimation.at, () => {
          if (played) return
          played = true
          play()
        }, () => {
          if (!scrollAnimation.replay || !played) return
          played = false
          reset()
        }))
      }
    }

    if (classToggle && !options.preview) {
      const { className } = classToggle
      cleanups.push(watchLine(resolveTarget(element, classToggle.target), classToggle.at,
        () => element.classList.add(className),
        () => element.classList.remove(className)))
      cleanups.push(() => element.classList.remove(className))
    }

    if (scrollTransform) {
      markUsed(used, scrollTransform.from)
      markUsed(used, scrollTransform.to)
      const channel = addChannel('scrollTransform')
      const from = fullPose(scrollTransform.from)
      const to = fullPose(scrollTransform.to)
      const ease = easeOf(scrollTransform.ease)
      let current = -1
      const update = (dt: number) => {
        const target = trackProgress(element, scrollTransform.track, own.lastY)
        current = current < 0 ? target : follow(current, target, scrollTransform.scrub, dt)
        const eased = ease(current)
        for (const key of KEYS) channel.pose[key] = from[key] + (to[key] - from[key]) * eased
        return current !== target
      }
      update(0)
      addHook(update)
    }

    if (scrollSpeed) {
      used.y = true
      const channel = addChannel('scrollSpeed')
      addHook(() => {
        const rect = element.getBoundingClientRect()
        const natural = rect.top - own.lastY
        channel.pose.y = (natural + rect.height / 2 - win.innerHeight / 2) * (scrollSpeed.speed - 1)
        return false
      })
    }

    if (scrollTransform || scrollSpeed) {
      listen(win, 'scroll', schedule, { passive: true })
      listen(win, 'resize', schedule)
    }

    if (pin && !options.preview) {
      let unpin: (() => void) | null = null
      const setUp = () => {
        const spacer = doc.createElement('div')
        spacer.setAttribute('aria-hidden', 'true')
        spacer.setAttribute('data-motion-spacer', '')
        element.after(spacer)
        const savedPosition = [element.style.position, element.style.top]
        element.style.position = 'sticky'
        element.style.top = '0px'
        const move = pin.mode === 'horizontal'
          ? (pin.move ? resolveTarget(element, pin.move) : (element.firstElementChild as HTMLElement | null))
          : null
        const frameEl = move && move !== element ? move.parentElement : null
        const savedOverflow = frameEl?.style.overflow ?? ''
        if (frameEl) frameEl.style.overflow = 'clip'
        const classHost = frameEl ?? element
        if (pin.className) classHost.classList.add(pin.className)
        let distance = 0
        const measure = () => {
          if (move && frameEl) {
            // Travel until the layer's far end meets the frame's far padding edge.
            const frameStyle = win.getComputedStyle(frameEl)
            const padding = (parseFloat(frameStyle.paddingLeft) || 0) + (parseFloat(frameStyle.paddingRight) || 0)
            distance = Math.max(0, move.offsetWidth - frameEl.clientWidth + padding)
          } else {
            distance = (pin.length / 100) * win.innerHeight
          }
          spacer.style.height = `${distance}px`
        }
        measure()
        // RTL content overflows to the left, so the track moves right.
        const direction = win.getComputedStyle(element).direction === 'rtl' ? 1 : -1
        let current = -1
        const hook: Hook = (dt) => {
          const naturalTop = spacer.getBoundingClientRect().top - element.offsetHeight
          const target = distance > 0 ? Math.max(0, Math.min(1, -naturalTop / distance)) : 0
          current = current < 0 ? target : follow(current, target, pin.scrub, dt)
          pinProgress.set(element, current)
          if (move && move !== element) move.style.translate = `${direction * current * distance}px 0`
          return current !== target
        }
        hooks.add(hook)
        const onResize = () => {
          measure()
          schedule()
        }
        win.addEventListener('resize', onResize)
        win.addEventListener('scroll', schedule, { passive: true })
        schedule()
        return () => {
          hooks.delete(hook)
          win.removeEventListener('resize', onResize)
          win.removeEventListener('scroll', schedule)
          pinProgress.delete(element)
          spacer.remove()
          element.style.position = savedPosition[0]
          element.style.top = savedPosition[1]
          if (frameEl) frameEl.style.overflow = savedOverflow
          if (pin.className) classHost.classList.remove(pin.className)
          if (move && move !== element) move.style.translate = ''
        }
      }
      // GSAP matchMedia: pin only on wide enough screens, and follow resizes.
      const query = win.matchMedia(`(min-width: ${pin.minWidth}px)`)
      const apply = () => {
        if (query.matches && !unpin) unpin = setUp()
        else if (!query.matches && unpin) {
          unpin()
          unpin = null
        }
      }
      apply()
      listen(query, 'change', apply)
      cleanups.push(() => unpin?.())
    }

    if (hover) {
      markUsed(used, hover.to)
      const channel = addChannel('hover')
      listen(element, 'pointerenter', () => animate(channel, fullPose(hover.to), hover.transition))
      listen(element, 'pointerleave', () => animate(channel, { ...IDENTITY }, hover.transition))
    }

    if (press) {
      markUsed(used, press.to)
      const channel = addChannel('press')
      const release = () => animate(channel, { ...IDENTITY }, press.transition)
      listen(element, 'pointerdown', () => animate(channel, fullPose(press.to), press.transition))
      listen(element, 'pointerup', release)
      listen(element, 'pointerleave', release)
      listen(element, 'pointercancel', release)
    }

    if (loop) {
      markUsed(used, loop.to)
      const channel = addChannel('loop')
      const target = fullPose(loop.to)
      const forward = () => animate(channel, target, loop.transition, back)
      const back = () => {
        if (loop.mirror) {
          animate(channel, { ...IDENTITY }, loop.transition, forward)
        } else {
          channel.pose = { ...IDENTITY }
          forward()
        }
      }
      forward()
    }

    if (drag) {
      if (drag.axis !== 'y') used.x = true
      if (drag.axis !== 'x') used.y = true
      const channel = addChannel('drag')
      let origin: { px: number; py: number; x: number; y: number } | null = null
      element.style.touchAction = drag.axis === 'x' ? 'pan-y' : drag.axis === 'y' ? 'pan-x' : 'none'
      element.style.cursor = 'grab'
      element.style.userSelect = 'none'
      listen(element, 'dragstart', (event) => event.preventDefault())
      listen(element, 'pointerdown', (event) => {
        const pointer = event as PointerEvent
        element.setPointerCapture(pointer.pointerId)
        channel.anim = null
        origin = { px: pointer.clientX, py: pointer.clientY, x: channel.pose.x, y: channel.pose.y }
        element.style.cursor = 'grabbing'
      })
      listen(element, 'pointermove', (event) => {
        if (!origin) return
        const pointer = event as PointerEvent
        if (drag.axis !== 'y') channel.pose.x = origin.x + pointer.clientX - origin.px
        if (drag.axis !== 'x') channel.pose.y = origin.y + pointer.clientY - origin.py
        schedule()
      })
      const end = () => {
        if (!origin) return
        origin = null
        element.style.cursor = 'grab'
        if (drag.snapBack) animate(channel, { ...IDENTITY }, drag.transition)
      }
      listen(element, 'pointerup', end)
      listen(element, 'pointercancel', end)
    }

    if (ticker && !options.preview) helpers.mountTicker(layout, element, ticker)
    if (carousel) helpers.mountCarousel(layout, element, carousel)

    if (smoothScroll && !options.preview) {
      // Lenis-style: wheel input moves a target, the page eases toward it.
      let target = win.scrollY
      let current = win.scrollY
      let active = false
      const maxScroll = () => doc.documentElement.scrollHeight - win.innerHeight
      const scrollsItself = (event: WheelEvent) => event.composedPath().some((node) => {
        if (!(node instanceof win.HTMLElement) || node === doc.body || node === doc.documentElement) return false
        const overflow = win.getComputedStyle(node).overflowY
        return (overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight
      })
      const startTo = (y: number) => {
        if (!active) current = win.scrollY
        target = Math.max(0, Math.min(maxScroll(), y))
        active = true
        schedule()
      }
      listen(win, 'wheel', (event) => {
        const wheel = event as WheelEvent
        if (wheel.ctrlKey || Math.abs(wheel.deltaX) > Math.abs(wheel.deltaY) || scrollsItself(wheel)) return
        wheel.preventDefault()
        const unit = wheel.deltaMode === 1 ? 16 : wheel.deltaMode === 2 ? win.innerHeight : 1
        startTo((active ? target : win.scrollY) + wheel.deltaY * unit * smoothScroll.wheelMultiplier)
      }, { passive: false })
      // Keyboard, scrollbar and touch scroll natively; follow them.
      listen(win, 'scroll', () => {
        if (!active) target = current = win.scrollY
      }, { passive: true })
      listen(doc, 'click', (event) => {
        const link = (event.target as Element | null)?.closest?.('a[href^="#"]')
        const id = link?.getAttribute('href')?.slice(1)
        const section = id ? doc.getElementById(decodeURIComponent(id)) : null
        if (!section) return
        event.preventDefault()
        startTo(section.getBoundingClientRect().top + win.scrollY - smoothScroll.anchorOffset)
        win.history.pushState(null, '', `#${id}`)
      })
      addHook((dt) => {
        if (!active) return false
        const factor = 1 - Math.pow(1 - smoothScroll.lerp, dt * 60)
        current += (target - current) * factor
        if (Math.abs(target - current) < 0.5) {
          current = target
          active = false
        }
        win.scrollTo(0, current)
        return active
      })
    }

    // Apply starting poses now, before the first paint.
    render(own)
    for (const state of partStates) render(state)
    element.setAttribute('data-motion-ready', '')
    schedule()

    return () => {
      for (const cleanup of cleanups) cleanup()
      for (const name of addedChannels) delete channels[name]
      for (const state of partStates) dropState(state)
      if (Object.keys(channels).length === 0) dropState(own)
      element.removeAttribute('data-motion-ready')
    }
  }

  function mountAll(root: ParentNode) {
    const reduced = win.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    // Site CSS hook: `html[data-motion-ready]` styles only apply when motion runs.
    if (!reduced) doc.documentElement.setAttribute('data-motion-ready', '')
    for (const element of root.querySelectorAll<HTMLElement>('[data-motion]')) {
      element.setAttribute('data-motion-ready', '')
      try {
        const config = JSON.parse(element.getAttribute('data-motion') ?? '{}') as MotionConfig
        // Reduced motion keeps only what is layout or direct manipulation.
        mount(element, reduced ? { carousel: config.carousel, drag: config.drag } : config)
      } catch (_err) {
        // A malformed attribute leaves the element static and visible.
      }
    }
  }

  return { mount, mountAll }
}

/** The published runtime script: the engine above, started on the document. */
export function motionRuntimeScript(): string {
  return `(${motionEngine.toString()})(window,${motionHelpersSource()}).mountAll(document);\n`
}

/**
 * Published CSS: hide entrance-animated elements until the runtime has applied
 * their starting pose, so they don't flash in at rest first. Scoped to
 * scripting browsers without reduced motion, the same set the runtime runs in.
 */
export const MOTION_RUNTIME_CSS =
  '@media (scripting: enabled) and (prefers-reduced-motion: no-preference){[data-motion-appear]:not([data-motion-ready]){visibility:hidden}}'
