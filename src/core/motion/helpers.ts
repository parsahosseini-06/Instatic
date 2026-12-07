/**
 * Self-contained helpers the motion engine (`./runtime`) receives as one
 * `helpers` parameter instead of importing them, so the published script can
 * serialise each with `toString` and the engine stays free of outside
 * references. Every function here MUST stay self-contained too: no imports,
 * no references to anything outside its own body.
 */

import type { MotionConfig } from './motion'

export type Ease = (t: number) => number

/** What a layout effect needs from the engine's mount: the window, listener and frame-hook registration, cleanups. */
export interface LayoutContext {
  win: Window & typeof globalThis
  listen: (target: EventTarget, type: string, handler: (event: Event) => void, opts?: AddEventListenerOptions | boolean) => void
  /** Per-frame work; returns true while it still needs frames. */
  addHook: (hook: (dt: number) => boolean) => void
  cleanups: Array<() => void>
}

export interface MotionHelpers {
  eases: Record<string, Ease>
  splitText: typeof splitText
  mountTicker: typeof mountTicker
  mountCarousel: typeof mountCarousel
}

/** CSS's eases and GSAP's families, by `MotionEase` name. */
export function createMotionEases(): Record<string, Ease> {
function bezier(x1: number, y1: number, x2: number, y2: number) {
  const at = (a: number, b: number, t: number) =>
    3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t
  return (x: number) => {
    let lo = 0
    let hi = 1
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2
      if (at(x1, x2, mid) < x) lo = mid
      else hi = mid
    }
    return at(y1, y2, (lo + hi) / 2)
  }
}
type Ease = (t: number) => number
const out = (ease: Ease): Ease => (t) => 1 - ease(1 - t)
const inOut = (ease: Ease): Ease => (t) => (t < 0.5 ? ease(t * 2) / 2 : 1 - ease((1 - t) * 2) / 2)
const EASES: Record<string, Ease> = {
  linear: (t) => t,
  ease: bezier(0.25, 0.1, 0.25, 1),
  easeIn: bezier(0.42, 0, 1, 1),
  easeOut: bezier(0, 0, 0.58, 1),
  easeInOut: bezier(0.42, 0, 0.58, 1),
}
// GSAP's ease families: powerN is t^(N+1), expo / circ / back as in GSAP.
const families: Record<string, Ease> = {
  power1: (t) => t * t,
  power2: (t) => t * t * t,
  power3: (t) => t * t * t * t,
  power4: (t) => t * t * t * t * t,
  expo: (t) => (t === 0 ? 0 : Math.pow(2, 10 * (t - 1))),
  circ: (t) => 1 - Math.sqrt(1 - t * t),
  back: (t) => t * t * (2.70158 * t - 1.70158),
}
for (const [name, ease] of Object.entries(families)) {
  EASES[`${name}In`] = ease
  EASES[`${name}Out`] = out(ease)
  EASES[`${name}InOut`] = inOut(ease)
}
EASES.elasticOut = (t) =>
  t === 0 || t === 1 ? t : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1
EASES.bounceOut = (t) => {
  const n = 7.5625
  const d = 2.75
  if (t < 1 / d) return n * t * t
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375
  return n * (t -= 2.625 / d) * t + 0.984375
}
  return EASES
}

/** Wrap each word (or character) of an element's text in an inline-block span (GSAP SplitText). */
export function splitText(doc: Document, element: HTMLElement, by: 'words' | 'chars'): HTMLElement[] {
    const parts: HTMLElement[] = []
    const walker = doc.createTreeWalker(element, 4 /* NodeFilter.SHOW_TEXT */)
    const texts: Text[] = []
    while (walker.nextNode()) texts.push(walker.currentNode as Text)
    for (const text of texts) {
      const fragment = doc.createDocumentFragment()
      for (const token of text.data.split(/(\s+)/)) {
        if (!token) continue
        if (/^\s+$/.test(token)) {
          fragment.append(token)
          continue
        }
        const word = doc.createElement('span')
        word.style.display = 'inline-block'
        if (by === 'chars') {
          for (const char of Array.from(token)) {
            const span = doc.createElement('span')
            span.style.display = 'inline-block'
            span.textContent = char
            word.append(span)
            parts.push(span)
          }
        } else {
          word.textContent = token
          parts.push(word)
        }
        fragment.append(word)
      }
      text.replaceWith(fragment)
    }
    return parts
}

/** Ticker (marquee): the children scroll past endlessly; clones fill the gap. */
export function mountTicker(ctx: LayoutContext, element: HTMLElement, ticker: NonNullable<MotionConfig['ticker']>) {
  const { win, listen, addHook, cleanups } = ctx
  const doc = win.document
  const horizontal = ticker.direction === 'left' || ticker.direction === 'right'
  const originals = Array.from(element.childNodes)
  const track = doc.createElement('div')
  track.setAttribute('data-motion-track', '')
  track.style.cssText =
    `display:flex;flex-direction:${horizontal ? 'row' : 'column'};gap:${ticker.gap}px;` +
    `${horizontal ? 'width' : 'height'}:max-content;will-change:translate`
  track.append(...originals)
  element.append(track)
  element.style.overflow = 'hidden'
  const size = () => (horizontal ? track.scrollWidth : track.scrollHeight)
  const containerSize = () => (horizontal ? element.clientWidth : element.clientHeight)
  const setLength = size() + ticker.gap
  // Enough copies that the visible window never runs past the end.
  const copies = setLength > 0 ? Math.ceil(containerSize() / setLength) + 1 : 0
  for (let i = 0; i < copies; i++) {
    for (const node of originals) {
      const clone = node.cloneNode(true)
      if (clone instanceof win.Element) {
        clone.setAttribute('aria-hidden', 'true')
        clone.setAttribute('inert', '')
      }
      track.append(clone)
    }
  }
  const forwards = ticker.direction === 'left' || ticker.direction === 'up'
  let offset = forwards ? 0 : -setLength
  let factor = 1
  listen(element, 'pointerenter', () => { factor = ticker.hoverFactor })
  listen(element, 'pointerleave', () => { factor = 1 })
  if (setLength > 0) {
    addHook((dt) => {
      offset += (forwards ? -1 : 1) * ticker.speed * factor * dt
      if (offset <= -setLength) offset += setLength
      if (offset > 0) offset -= setLength
      track.style.translate = horizontal ? `${offset}px 0` : `0 ${offset}px`
      return true
    })
  }
  cleanups.push(() => {
    element.append(...originals)
    track.remove()
  })
}

/** Carousel: the children become a scroll-snapping slide row with mouse drag and optional autoplay. */
export function mountCarousel(ctx: LayoutContext, element: HTMLElement, carousel: NonNullable<MotionConfig['carousel']>) {
  const { win, listen, cleanups } = ctx
  const style = element.style
  style.display = 'flex'
  style.gap = `${carousel.gap}px`
  style.overflowX = 'auto'
  style.scrollSnapType = 'x mandatory'
  style.overscrollBehaviorX = 'contain'
  style.setProperty('scrollbar-width', 'none')
  const slides = Array.from(element.children) as HTMLElement[]
  const slideStyles = slides.map((slide) => slide.getAttribute('style'))
  for (const slide of slides) {
    slide.style.flexShrink = '0'
    slide.style.scrollSnapAlign = carousel.align
  }
  cleanups.push(() => slides.forEach((slide, i) => {
    if (slideStyles[i] === null) slide.removeAttribute('style')
    else slide.setAttribute('style', slideStyles[i] as string)
  }))

  // Mouse drag-to-scroll; touch and trackpads scroll natively.
  let grab: { x: number; left: number } | null = null
  listen(element, 'pointerdown', (event) => {
    const pointer = event as PointerEvent
    if (pointer.pointerType !== 'mouse') return
    grab = { x: pointer.clientX, left: element.scrollLeft }
    style.scrollSnapType = 'none'
  })
  listen(win, 'pointermove', (event) => {
    if (grab) element.scrollLeft = grab.left - ((event as PointerEvent).clientX - grab.x)
  })
  listen(win, 'pointerup', () => {
    if (!grab) return
    grab = null
    style.scrollSnapType = 'x mandatory'
  })

  if (carousel.autoplay > 0) {
    let paused = false
    listen(element, 'pointerenter', () => { paused = true })
    listen(element, 'pointerleave', () => { paused = false })
    const timer = win.setInterval(() => {
      if (paused || grab) return
      const stepSize = (slides[0]?.offsetWidth ?? element.clientWidth) + carousel.gap
      const atEnd = element.scrollLeft >= element.scrollWidth - element.clientWidth - 1
      element.scrollTo({ left: atEnd ? 0 : element.scrollLeft + stepSize, behavior: 'smooth' })
    }, carousel.autoplay * 1000)
    cleanups.push(() => win.clearInterval(timer))
  }
}

export function motionHelpers(): MotionHelpers {
  return { eases: createMotionEases(), splitText, mountTicker, mountCarousel }
}

/** The same helpers as a JavaScript expression, for the published script. */
export function motionHelpersSource(): string {
  return `{eases:(${createMotionEases.toString()})(),splitText:${splitText.toString()},` +
    `mountTicker:${mountTicker.toString()},mountCarousel:${mountCarousel.toString()}}`
}
