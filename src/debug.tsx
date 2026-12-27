import { useEffect, useRef } from 'react'
import type { Dive } from './dive/useDive'
import { scroll } from './scroll'

// ?debug: the frame rate and the render scale, as they really are
export const DEBUG = new URLSearchParams(location.search).has('debug')

export function Debug({ meadow, desert }: { meadow: Dive; desert: Dive }) {
  const el = useRef<HTMLDivElement>(null)
  const { engine: near } = meadow,
    { engine: far, setTarget } = desert
  useEffect(() => {
    // a handle for browser tests, not on the public site
    if (import.meta.env.MODE !== 'production')
      Object.assign(window, { __site: { engines: { meadow: near, desert: far }, scroll, setTarget } })
    let raf = 0,
      last = performance.now(),
      average = 16.7,
      worst = 0,
      frames = 0
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const gap = now - last
      last = now
      if (gap <= 0 || gap >= 500) return
      average = average * 0.9 + gap * 0.1
      frames++
      if (frames > 30) worst = Math.max(worst * 0.995, gap)
      if (frames % 10 || !el.current) return
      const scales = [near, far].map(engine => engine.current?.renderScale ?? '-').join(' / ')
      el.current.textContent = `${(1000 / average).toFixed(0)} fps · worst ${worst.toFixed(0)} ms · render scale ${scales}`
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [near, far, setTarget])
  return <div ref={el} className="debug" />
}
