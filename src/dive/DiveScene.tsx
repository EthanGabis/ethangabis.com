import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import type { Dive } from './useDive'

export interface Overlay {
  id: string
  node: ReactNode
  className?: string
  mode?: 'map' | 'reveal'
}

// The fixed stage: canvas + one viewport-sized overlay slot per target + free DOM children (text, chrome) that position
// themselves via dive.onFrame / dive.project; `before` paints between the canvas and the slots (lights on the painting). Slot modes: 'map' (default) — the slot is mapped onto the glass by a per-frame
// matrix3d, so its content scales with the window; 'reveal' — the slot stays full-size and the glass is a hole cut with
// clip-path, so the dive widens the hole over a world that never moves or zooms.
// `inert`: a scene nested on another scene's glass is a picture until the handoff — no pointer, hover or focus anywhere in it.
export function DiveScene({
  dive,
  overlays = [],
  before,
  children,
  className = '',
  style,
  inert,
  on = dive.shown,
}: {
  dive: Dive
  on?: boolean
  overlays?: Overlay[]
  before?: ReactNode
  children?: ReactNode
  className?: string
  style?: CSSProperties
  inert?: boolean
}) {
  const slots = useRef<Record<string, HTMLDivElement | null>>({})
  useEffect(
    () =>
      dive.onFrame(f => {
        const e = dive.engine.current
        if (!e) return
        for (const id in slots.current) {
          const el = slots.current[id]
          if (!el) continue
          const seen = e.isReady && !e.isOff(id) ? 'visible' : 'hidden'
          if (el.style.visibility !== seen) el.style.visibility = seen
          if (seen === 'hidden') continue
          if (el.dataset.mode === 'reveal') {
            el.style.clipPath = e.getOverlayClip(id)
            el.style.opacity = id !== f.targetId && f.cover > 0.55 ? '0' : '1'
          } // other holes go once the target owns the screen
          else {
            el.style.transform = e.getOverlayMatrix(id)
            const [w, h] = e.getOverlaySlot(id),
              ws = `${w}px`,
              hs = `${h}px` // the slot's own layout box (see DiveEngine.getOverlaySlot); its content lays out in it
            if (el.style.width !== ws) el.style.width = ws
            if (el.style.height !== hs) {
              el.style.height = hs
              // a glass taller than the screen: what stands at the scene's top and bottom keeps its place on the screen (--st, --sb: index.css)
              const more = (h - e.size[1]) / 2
              for (const k of ['--st', '--sb'])
                if (more > 0.5) el.style.setProperty(k, `${more}px`)
                else el.style.removeProperty(k)
            }
          }
        }
      }),
    [dive.onFrame],
  ) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={`stage ${on ? 'ready' : ''} ${className}`} style={style} inert={inert}>
      <canvas ref={dive.canvasRef} />
      {before}
      {overlays.map(o => (
        <div
          key={o.id}
          className={`overlay ${o.className ?? ''}`}
          data-mode={o.mode}
          ref={el => {
            slots.current[o.id] = el
          }}
        >
          {o.node}
        </div>
      ))}
      {children}
    </div>
  )
}
