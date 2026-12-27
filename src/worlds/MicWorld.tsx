import { useEffect, useRef } from 'react'
import { smooth } from '../dive/math'
import { MicBackground } from '../mic/MicBackground'
import { MicLogo } from '../mic/MicLogo'
import { MIC_URL } from '../links'
import { PASS, type Feed } from './shared'

// hebrew-tts.com's hero (200vh mesh, parallax on) filling the world's 160% box. The mesh is mounted 60vh down the box so
// its white valley sits at the top of the glass at rest, and slides up 30vh with the straightening so the mesh top meets
// the viewport top at p=1 — the site's own framing. The pill in the centre opens the product; it appears once the visitor is in.
export function MicWorld({ onFrame, arrived }: { onFrame: Feed; arrived: boolean }) {
  const mesh = useRef<HTMLDivElement>(null)
  useEffect(
    () =>
      onFrame(({ p }) => {
        mesh.current!.style.transform = `translateY(${-0.3 * innerHeight * smooth(0.45, 1, p)}px)`
        mesh.current!.classList.toggle('still', p <= PASS[0] + 0.005) // 29 large blurred shapes: they drift only once the pane in front clears
      }),
    [onFrame],
  )
  return (
    <div className="mic-hero">
      <div ref={mesh} className="mic-mesh">
        <MicBackground />
      </div>
      <a
        className={`glass-white-landing mic-pill mic-cta ${arrived ? 'on' : ''}`}
        href={MIC_URL}
        target="_blank"
        rel="noopener"
      >
        <MicLogo />
      </a>
      <p className={`mic-note ${arrived ? 'on' : ''}`}>Mic is a live product. Press the logo to open it.</p>
    </div>
  )
}
