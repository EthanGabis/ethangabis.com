// ?debug: a readout of what the machine is really doing, and window.__site, the handle the measuring scripts in tools/ use.
import { useEffect, useRef } from 'react'
import type { Dive } from './dive/useDive'
import { scroll } from './scroll'

export const DEBUG = new URLSearchParams(location.search).has('debug')

export function Debug({ meadow, desert }: { meadow: Dive; desert: Dive }) {
  const el = useRef<HTMLDivElement>(null)
  useEffect(() => {
    Object.assign(window, {
      __site: {
        engines: { meadow: meadow.engine, desert: desert.engine },
        scroll,
        setTarget: desert.setTarget,
      },
    })
    let raf = 0,
      last = performance.now(),
      ema = 16.7,
      worst = 0,
      n = 0
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const gap = now - last
      last = now
      if (gap > 0 && gap < 500) {
        ema = ema * 0.9 + gap * 0.1
        if (++n > 30) worst = Math.max(worst * 0.995, gap)
      }
      if (n % 10 || !el.current) return
      const q = [meadow, desert].map(d => d.engine.current?.renderScale ?? '-').join(' / ')
      el.current.textContent = `${(1000 / ema).toFixed(0)} fps · worst ${worst.toFixed(0)} ms · render scale ${q}`
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [meadow.engine, desert.engine]) // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={el} className="debug" />
}
