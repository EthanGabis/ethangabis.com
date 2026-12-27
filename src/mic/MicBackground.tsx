import { useEffect, useState } from 'react'
import { useMouseParallax } from './useMouseParallax'
import './mic-background.css'

const fill = { position: 'absolute', inset: 0 } as const

// back to front
const blobs = [
  'blob-shadow-left',
  'blob-shadow-right',
  'ridge-far',
  'ridge-mid',
  'ridge-near',
  'blob-sky-left',
  'blob-sky-right',
  'blob-ocean-left',
  'blob-ocean-right',
  'blob-navy-left',
  'blob-navy-right',
  'blob-deep-center',
  'blob-accent-left',
  'blob-accent-right',
  'blob-accent-bottom-left',
  'blob-highlight-bottom',
  'blob-mist-left',
  'blob-mist-right',
  'orb-large-1',
  'orb-large-2',
  'orb-large-3',
  'orb-medium-1',
  'orb-medium-2',
  'orb-medium-3',
  'orb-medium-4',
  'orb-small-1',
  'orb-small-2',
  'orb-small-3',
  'orb-small-4',
]

// The hero background of hebrew-tts.com, without its text. It fills its parent, which must be 200vh tall: the live site shows
// the top 100vh, and the white valley and the U shape are sized for that box.
export function MicBackground() {
  const [loaded, setLoaded] = useState(false)
  const { x } = useMouseParallax({ intensity: 25, disabled: !loaded })

  useEffect(() => {
    const t = setTimeout(() => setLoaded(true), 1900) // the entrance: 1.5 s, after a 0.2 s delay
    return () => clearTimeout(t)
  }, [])

  return (
    <div style={fill}>
      <div style={{ ...fill, zIndex: 1, overflow: 'hidden' }}>
        <div
          // `with-entrance` is swapped out (not kept) once loaded: its `forwards` fill
          // would otherwise pin `transform` and swallow the parallax translateX.
          className={`gradient-mesh ${loaded ? 'loaded' : 'with-entrance'}`}
          style={{ transform: `translateX(${loaded ? x * 0.5 : 0}px)`, pointerEvents: 'none' }}
        >
          {blobs.map(c => (
            <div key={c} className={`blob ${c}`} />
          ))}

          <div
            style={{
              ...fill,
              pointerEvents: 'none',
              backgroundImage: 'url(/mic/grain.png)',
              backgroundRepeat: 'repeat',
              backgroundSize: '100px 100px',
              opacity: 0.4,
              mixBlendMode: 'overlay',
            }}
          />

          <div className="aurora-rays-1" />
          <div className="aurora-rays-2" />
        </div>

        <div className="gradient-u-shape" />
        <div className="gradient-white-valley" />
      </div>
    </div>
  )
}
