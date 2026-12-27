import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import type { DiveEngine } from './DiveEngine'
import type { Dive } from './useDive'

export interface Overlay {
  id: string
  node: ReactNode
  // 'map': the page is mapped onto the glass and scales with it. 'reveal': the page keeps its full size behind the glass,
  // and the dive only opens the hole in front of it.
  mode: 'map' | 'reveal'
}

interface Props {
  dive: Dive
  shown?: boolean
  overlays: Overlay[]
  before?: ReactNode // between the painting and the pages: light and smoke
  children?: ReactNode
  className?: string
  style?: CSSProperties
  inert?: boolean // a scene on another one's glass is only a picture: no pointer, no focus
}

const set = (style: CSSStyleDeclaration, key: 'width' | 'height' | 'visibility', value: string) => {
  if (style[key] === value) return false
  style[key] = value
  return true
}

function mapOnto(el: HTMLElement, id: string, engine: DiveEngine) {
  el.style.transform = engine.getOverlayMatrix(id)
  const [width, height] = engine.getOverlaySlot(id)
  set(el.style, 'width', `${width}px`)
  if (!set(el.style, 'height', `${height}px`)) return
  // the glass is taller than the screen: what stands at the top and bottom of the page keeps its place on the screen
  const more = (height - engine.size[1]) / 2
  for (const inset of ['--st', '--sb'])
    if (more > 0.5) el.style.setProperty(inset, `${more}px`)
    else el.style.removeProperty(inset)
}

// The stage of a scene: the canvas, one slot for the page on each target's glass, and free children, which place themselves
// with dive.onFrame.
export function DiveScene({
  dive: { canvasRef, engine, onFrame, shown },
  shown: on = shown,
  overlays,
  before,
  children,
  className = '',
  style,
  inert,
}: Props) {
  const slots = useRef<Record<string, HTMLDivElement | null>>({})
  useEffect(
    () =>
      onFrame(frame => {
        const e = engine.current
        if (!e) return
        for (const [id, el] of Object.entries(slots.current)) {
          if (!el) continue
          const visible = e.isReady && !e.isOff(id)
          set(el.style, 'visibility', visible ? 'visible' : 'hidden')
          if (!visible) continue
          if (el.dataset.mode === 'map') mapOnto(el, id, e)
          else {
            el.style.clipPath = e.getOverlayClip(id)
            el.style.opacity = id !== frame.targetId && frame.cover > 0.55 ? '0' : '1'
          }
        }
      }),
    [engine, onFrame],
  )
  return (
    <div className={`stage ${on ? 'ready' : ''} ${className}`} style={style} inert={inert}>
      <canvas ref={canvasRef} />
      {before}
      {overlays.map(({ id, mode, node }) => (
        <div
          key={id}
          className="overlay"
          data-mode={mode}
          ref={el => {
            slots.current[id] = el
          }}
        >
          {node}
        </div>
      ))}
      {children}
    </div>
  )
}
