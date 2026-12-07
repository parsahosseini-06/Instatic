/**
 * Motion effects (`motion` prop, `@core/motion`): the publisher compiles them
 * to a `data-motion` attribute plus the shared runtime, and the runtime
 * mounts them from that attribute on the published page.
 */

import { describe, expect, it } from 'bun:test'
import { makeModule, makePage, makeRegistry, makeSite } from '../publisher/helpers'
import { publishPage } from '@core/publisher'
import {
  DEFAULT_MOTION_EFFECTS,
  MOTION_RUNTIME_ID,
  createMotionRuntime,
  motionRuntimeScript,
  readMotion,
} from '@core/motion'

const registry = makeRegistry({
  'base.body': makeModule('base.body', {
    canHaveChildren: true,
    render: (_props, children) => ({ html: `<main>${children.join('')}</main>` }),
  }),
  'base.text': makeModule('base.text', {
    render: (props) => ({ html: `<p>${String((props as { text: string }).text)}</p>` }),
  }),
})

function page(motion?: unknown) {
  const p = makePage({
    root: { moduleId: 'base.body', children: ['t', 's'] },
    t: { moduleId: 'base.text', children: [], props: { text: 'Hi' } },
    s: { moduleId: 'base.text', children: [], props: { text: 'Section' } },
  })
  if (motion !== undefined) p.nodes.t!.props.motion = motion
  return p
}

describe('motion effects', () => {
  it('reads every default effect, and drops invalid or empty configs', () => {
    expect(readMotion({ motion: DEFAULT_MOTION_EFFECTS })).toEqual(DEFAULT_MOTION_EFFECTS)
    expect(readMotion({})).toBeNull()
    expect(readMotion({ motion: {} })).toBeNull()
    expect(readMotion({ motion: { hover: { to: { opacity: 4 }, transition: DEFAULT_MOTION_EFFECTS.hover.transition } } })).toBeNull()
  })

  it('compiles effects to a data attribute and ships the runtime once', () => {
    const motion = { appear: DEFAULT_MOTION_EFFECTS.appear, hover: DEFAULT_MOTION_EFFECTS.hover }
    const result = publishPage(page(motion), makeSite(), registry)
    expect(result.html).toMatch(/<p data-motion="\{&quot;appear&quot;[^"]*" data-motion-appear>Hi<\/p>/)
    expect(result.jsModuleIds).toContain(MOTION_RUNTIME_ID)
    expect(result.html).toContain('[data-motion-appear]:not([data-motion-ready])')
  })

  it('ships nothing on a page without motion', () => {
    const result = publishPage(page(), makeSite(), registry)
    expect(result.html).not.toContain('data-motion')
    expect(result.jsModuleIds).not.toContain(MOTION_RUNTIME_ID)
  })

  it('serialises a self-contained runtime script', () => {
    expect(() => new Function(motionRuntimeScript())).not.toThrow()
  })

  it('mounts from the attribute, builds a ticker track and restores on cleanup', () => {
    document.body.innerHTML = '<div id="t"><span>A</span><span>B</span></div>'
    const element = document.getElementById('t')!
    const cleanup = createMotionRuntime(window).mount(element, {
      ticker: DEFAULT_MOTION_EFFECTS.ticker,
      hover: DEFAULT_MOTION_EFFECTS.hover,
    })
    expect(element.hasAttribute('data-motion-ready')).toBe(true)
    expect(element.querySelector('[data-motion-track]')).not.toBeNull()
    expect(element.style.scale).toBe('1')
    cleanup()
    expect(element.querySelector('[data-motion-track]')).toBeNull()
    expect(element.children).toHaveLength(2)
    expect(element.getAttribute('style')).toBeNull()
  })

  it('marks the section a scroll transform tracks', () => {
    const motion = {
      scrollTransform: {
        ...DEFAULT_MOTION_EFFECTS.scrollTransform,
        track: { target: 's', start: { element: 0, viewport: 50 }, end: { element: 100, viewport: 50 } },
      },
    }
    const html = publishPage(page(motion), makeSite(), registry).html
    expect(html).toContain('<p data-motion-section="s">Section</p>')
    expect(readMotion({ motion: { scrollTransform: { ...motion.scrollTransform, track: { ...motion.scrollTransform.track, target: 'a"b' } } } })).toBeNull()
  })

  it('maps scroll position between the start and end offsets of the tracked section', () => {
    document.body.innerHTML = '<div id="me"></div><section data-motion-section="sec"></section>'
    const element = document.getElementById('me')!
    const section = document.querySelector<HTMLElement>('section')!
    let sectionTop = 0
    section.getBoundingClientRect = () => ({ top: sectionTop, height: 400 }) as DOMRect
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true })
    const config = {
      scrollTransform: {
        from: { opacity: 0 }, to: { opacity: 1 }, scrub: 0, ease: 'linear' as const,
        // section top meets viewport center → section bottom meets viewport center
        track: { target: 'sec', start: { element: 0, viewport: 50 }, end: { element: 100, viewport: 50 } },
      },
    }
    const opacityAt = (top: number) => {
      sectionTop = top
      const cleanup = createMotionRuntime(window).mount(element, config)
      const value = Number(element.style.opacity)
      cleanup()
      return value
    }
    expect(opacityAt(600)).toBe(0)
    expect(opacityAt(400)).toBe(0)
    expect(opacityAt(200)).toBeCloseTo(0.5)
    expect(opacityAt(0)).toBe(1)
    expect(opacityAt(-300)).toBe(1)
  })

  it('publishes the site direction and body-level smooth scroll', () => {
    const p = page()
    p.nodes.root!.props.motion = { smoothScroll: DEFAULT_MOTION_EFFECTS.smoothScroll }
    const site = makeSite()
    site.settings.language = 'fa'
    site.settings.direction = 'rtl'
    const result = publishPage(p, site, registry)
    expect(result.html).toContain('<html lang="fa" dir="rtl">')
    expect(result.html).toMatch(/<body data-motion="\{&quot;smoothScroll&quot;/)
    expect(result.jsModuleIds).toContain(MOTION_RUNTIME_ID)
  })

  it('splits text into staggered words and restores it on cleanup', () => {
    document.body.innerHTML = '<h2 id="h">Hello brave world</h2>'
    const element = document.getElementById('h')!
    const cleanup = createMotionRuntime(window).mount(element, {
      appear: { ...DEFAULT_MOTION_EFFECTS.appear, animate: 'words', from: { opacity: 0, clipLeft: 100 } },
    })
    const words = element.querySelectorAll('span')
    expect(words).toHaveLength(3)
    expect(element.textContent).toBe('Hello brave world')
    cleanup()
    expect(words[0]!.getAttribute('style')).toContain('inline-block')
  })

  it('writes clip, axis scale and origin from a scroll transform', () => {
    document.body.innerHTML = '<div id="bar"></div>'
    const element = document.getElementById('bar')!
    element.getBoundingClientRect = () => ({ top: -10000, height: 10 }) as DOMRect
    const cleanup = createMotionRuntime(window).mount(element, {
      origin: 'left',
      scrollTransform: {
        from: { scaleX: 0, clipRight: 100 }, to: { scaleX: 1, clipRight: 0 },
        track: { target: '', start: { element: 0, viewport: 100 }, end: { element: 100, viewport: 0 } },
        scrub: 0, ease: 'power2Out',
      },
    })
    expect(element.style.scale).toBe('1')
    expect(element.style.clipPath).toBe('inset(0% 0% 0% 0%)')
    expect(element.style.transformOrigin).toBe('left')
    cleanup()
  })

  it('runs the published script on a page: mounts every [data-motion] element', () => {
    document.body.innerHTML = `<div id="a" data-motion='${JSON.stringify({ appear: { ...DEFAULT_MOTION_EFFECTS.appear, animate: 'words' } })}'>One two</div>`
    new Function(motionRuntimeScript())()
    const element = document.getElementById('a')!
    expect(element.hasAttribute('data-motion-ready')).toBe(true)
    expect(element.querySelectorAll('span')).toHaveLength(2)
    expect(document.documentElement.hasAttribute('data-motion-ready')).toBe(true)
  })
})
