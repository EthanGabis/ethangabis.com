import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { MOBILE } from '../mobile'
import { REDUCED } from '../reduced'
import type { DiveConfig, FrameInfo } from './config'
import { DiveEngine } from './DiveEngine'

const STEPS = [0.1, 0.6, 0.99] // every progress that a component compares `p` with

type Listener = (f: FrameInfo) => void

interface Controls {
  canvasRef: RefObject<HTMLCanvasElement | null>
  engine: RefObject<DiveEngine | null>
  onFrame(listener: Listener): () => void
  setTarget(id: string): void
  rest(): void // nested and still again: full sharpness for the next way in
  project(x: number, y: number, exponent?: number): number[]
}
// The controls never change. The state changes with the pictures, and `p` only when it passes one of STEPS, so a dive does
// not render the page again in every frame (engine.current.progress is exact).
export interface Dive extends Controls {
  p: number
  shown: boolean // the first picture is up
  ready: boolean // every picture is up
  failed: boolean // the first picture did not come
}

// A phone draws a scene on another one's glass with fewer pixels, because it is laid out wider than the screen. On the way
// out it draws fewer still: that size is made in the first moment of the movement, and the picture only gets smaller.
function renderScale(canvas: HTMLCanvasElement, leaving: boolean) {
  if (!MOBILE || canvas.clientWidth <= innerWidth * 1.2) return 1
  return Math.min(1, (leaving ? 1 : 1.5) / Math.min(devicePixelRatio || 1, 2))
}

// Mounts an engine on the scene's canvas. The frame loop runs while `active`; the pointer always counts, because a nested
// scene has parallax too. `wait` holds the engine back: many 4K textures at the same time make the page stutter.
export function useDive(config: DiveConfig, active: boolean, wait = false): Dive {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const engine = useRef<DiveEngine | null>(null)
  const listeners = useRef(new Set<Listener>())
  const leaving = useRef(false) // it was the screen, and has not been at rest on the glass since
  const [p, setP] = useState(0)
  const [state, setState] = useState<'loading' | 'shown' | 'ready' | 'failed'>('loading')

  useEffect(() => {
    if (wait) return
    const canvas = canvasRef.current!
    const e = new DiveEngine(canvas, { reducedMotion: REDUCED, lite: MOBILE, ...config })
    engine.current = e
    const set = (next: typeof state) => () => {
      if (engine.current === e) setState(next)
    }
    e.shown.then(set('shown'), set('failed'))
    e.ready.then(set('ready'), () => {}) // `shown` has the error
    let passed = -1
    e.onFrame(frame => {
      for (const listener of listeners.current) listener(frame)
      const now = STEPS.filter(step => frame.p >= step).length
      if (now === passed) return
      passed = now
      setP(frame.p)
    })
    const onMove = (ev: PointerEvent) => {
      // a finger is not a cursor: no parallax under a swipe
      if (!MOBILE) e.setPointer(ev.clientX / innerWidth - 0.5, ev.clientY / innerHeight - 0.5)
    }
    const observer = new ResizeObserver(() => e.resize(renderScale(canvas, leaving.current)))
    observer.observe(canvas)
    e.resize(renderScale(canvas, false))
    addEventListener('pointermove', onMove, { passive: true })
    return () => {
      removeEventListener('pointermove', onMove)
      observer.disconnect()
      e.dispose()
      engine.current = null
    }
  }, [config, wait])

  useEffect(() => {
    const e = engine.current
    if (!e || !active) return
    e.start()
    leaving.current = true
    return () => e.stop()
  }, [active, wait])

  const controls = useMemo<Controls>(
    () => ({
      canvasRef,
      engine,
      onFrame(listener) {
        const all = listeners.current
        all.add(listener)
        return () => {
          all.delete(listener)
        }
      },
      setTarget: id => engine.current?.setTarget(id),
      rest() {
        if (!leaving.current) return
        leaving.current = false
        engine.current?.resize(renderScale(canvasRef.current!, false))
      },
      project: (x, y, exponent) => engine.current?.projectPoint(x, y, exponent) ?? [0, 0],
    }),
    [],
  )
  const ready = state === 'ready'
  return { ...controls, p, ready, shown: ready || state === 'shown', failed: state === 'failed' }
}
