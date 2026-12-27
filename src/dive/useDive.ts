import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import type { DiveConfig, FrameInfo } from './config'
import { DiveEngine } from './DiveEngine'
import { MOBILE } from '../mobile'
import { REDUCED } from '../reduced'

// A phone renders 2 px per CSS px, and 1.5 while the scene is nested and laid out wider than the screen. On the way out it
// changes to that size in the first moment of the movement, so it takes 1 px there: quick to make, and it only gets smaller.
const scale = (c: HTMLCanvasElement, out: boolean) =>
  MOBILE && c.clientWidth > innerWidth * 1.2
    ? Math.min(1, (out ? 1 : 1.5) / Math.min(devicePixelRatio || 1, 2))
    : 1

const STEPS = [0.1, 0.6, 0.99] // every value that a component compares p with

export interface Dive {
  canvasRef: RefObject<HTMLCanvasElement | null>
  engine: RefObject<DiveEngine | null>
  p: number // changes only when it crosses one of STEPS, so a dive does not re-render the page on every frame; engine.current.progress is exact
  ready: boolean // every texture is up (the desert waits for this before it builds its own engine)
  shown: boolean // the backplate is up: the scene can be faded in
  onFrame(cb: (f: FrameInfo) => void): () => void
  setTarget(id: string): void
  rest(): void // nested and still again: full sharpness for the next way in
  overlayStyle(id: string): CSSProperties
  project(fx: number, fy: number, exponent?: number): number[]
}

// Mounts the engine on the scene's canvas. Pointer + resize (of the canvas's own box) are always bound (an embedded scene still parallaxes); the
// frame loop runs while `active`. Progress comes from the app's scroll controller (src/scroll.ts), never from here.
export function useDive(config: DiveConfig, active: boolean, wait = false): Dive {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const engine = useRef<DiveEngine | null>(null)
  const out = useRef(false) // it was the screen, and has not been back at rest on the glass since
  const cbs = useRef(new Set<(f: FrameInfo) => void>())
  const [p, setP] = useState(0)
  const [ready, setReady] = useState(false)
  const [shown, setShown] = useState(false)

  useEffect(() => {
    if (wait) return // a nested scene holds off until the one around it is up: nine 4K textures at once is what made the load stutter
    const e = new DiveEngine(canvasRef.current!, { reducedMotion: REDUCED, lite: MOBILE, ...config })
    engine.current = e
    e.shown.then(() => setShown(true))
    e.ready.then(() => setReady(true))
    let q = -1
    e.onFrame(f => {
      for (const cb of cbs.current) cb(f)
      const now = STEPS.filter(s => f.p >= s).length
      if (now !== q) {
        q = now
        setP(f.p)
      }
    })
    const onMove = (ev: PointerEvent) => {
      if (!MOBILE) e.setPointer(ev.clientX / innerWidth - 0.5, ev.clientY / innerHeight - 0.5)
    } // a finger is not a cursor: no parallax wobble under a swipe
    const ro = new ResizeObserver(() => e.resize(scale(canvasRef.current!, out.current))) // the canvas's own box: the viewport, or a slot on another scene's glass
    ro.observe(canvasRef.current!)
    e.resize(scale(canvasRef.current!, false))
    addEventListener('pointermove', onMove, { passive: true })
    return () => {
      removeEventListener('pointermove', onMove)
      ro.disconnect()
      e.dispose()
      engine.current = null
    }
  }, [wait]) // eslint-disable-line react-hooks/exhaustive-deps -- config is static per scene

  useEffect(() => {
    const e = engine.current
    if (!e || !active) return
    e.start()
    out.current = true
    return () => e.stop()
  }, [active, wait])

  return useMemo<Dive>(
    () => ({
      canvasRef,
      engine,
      p,
      ready,
      shown,
      onFrame: cb => {
        cbs.current.add(cb)
        return () => {
          cbs.current.delete(cb)
        }
      },
      rest: () => {
        if (out.current) {
          out.current = false
          engine.current?.resize(scale(canvasRef.current!, false))
        }
      },
      setTarget: id => engine.current?.setTarget(id),
      overlayStyle: id => ({ transform: engine.current?.getOverlayMatrix(id) }),
      project: (fx, fy, exponent) => engine.current?.projectPoint(fx, fy, exponent) ?? [0, 0],
    }),
    [p, ready, shown],
  )
}
