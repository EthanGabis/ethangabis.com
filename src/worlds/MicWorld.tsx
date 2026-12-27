import { useEffect, useRef } from 'react'
import { smooth } from '../dive/math'
import { MIC_URL } from '../links'
import { MicBackground } from '../mic/MicBackground'
import { MicLogo } from '../mic/MicLogo'
import { PASS, type Feed } from './shared'

// The hero of hebrew-tts.com. Its mesh stands low at rest, so the white part of it is at the top of the glass, and slides up
// to its place on the real site as the dive ends. The logo opens the product.
export function MicWorld({ onFrame, arrived }: { onFrame: Feed; arrived: boolean }) {
  const mesh = useRef<HTMLDivElement>(null)
  useEffect(
    () =>
      onFrame(({ p }) => {
        const { style, classList } = mesh.current!
        style.transform = `translateY(${-0.3 * innerHeight * smooth(0.45, 1, p)}px)`
        classList.toggle('still', p <= PASS[0] + 0.005) // 29 large blurred shapes: they move only once the pane clears
      }),
    [onFrame],
  )
  return (
    <div className="mic-hero">
      <div ref={mesh} className="mic-mesh">
        <MicBackground />
      </div>
      <a className={`mic-cta ${arrived ? 'on' : ''}`} href={MIC_URL} target="_blank" rel="noopener">
        <MicLogo />
      </a>
      <p className={`mic-note ${arrived ? 'on' : ''}`}>Mic is a live product. Press the logo to open it.</p>
    </div>
  )
}
