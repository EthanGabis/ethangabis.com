import { useEffect, useRef } from 'react'
import { listen } from '../listen'
import { REDUCED } from '../reduced'

const TRAVEL = 25 // px that the mesh follows the cursor, from side to side

// back to front
const SHAPES = [
  ...['blob-shadow-left', 'blob-shadow-right'],
  ...['ridge-far', 'ridge-mid', 'ridge-near'],
  ...['blob-sky-left', 'blob-sky-right'],
  ...['blob-ocean-left', 'blob-ocean-right'],
  ...['blob-navy-left', 'blob-navy-right', 'blob-deep-center'],
  ...['blob-accent-left', 'blob-accent-right', 'blob-accent-bottom-left', 'blob-highlight-bottom'],
  ...['blob-mist-left', 'blob-mist-right'],
  ...['orb-large-1', 'orb-large-2', 'orb-large-3'],
  ...['orb-medium-1', 'orb-medium-2', 'orb-medium-3', 'orb-medium-4'],
  ...['orb-small-1', 'orb-small-2', 'orb-small-3', 'orb-small-4'],
]

// The background of the hero of hebrew-tts.com. It fills its parent, which must be 200vh tall: the site shows the top half.
export function MicBackground() {
  const mesh = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (REDUCED) return
    return listen({
      pointermove: ev => {
        if (ev.pointerType === 'mouse')
          mesh.current!.style.transform = `translateX(${(ev.clientX / innerWidth - 0.5) * TRAVEL}px)`
      },
    })
  }, [])
  return (
    <div className="mic-background">
      <div ref={mesh} className="gradient-mesh">
        {SHAPES.map(shape => (
          <div key={shape} className={`blob ${shape}`} />
        ))}
        <div className="mic-grain" />
        <div className="aurora-rays-1" />
        <div className="aurora-rays-2" />
      </div>
      <div className="gradient-u-shape" />
      <div className="gradient-white-valley" />
    </div>
  )
}
