import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { DiveConfig, Quad } from '../dive/config'
import { smooth } from '../dive/math'
import { DiveScene } from '../dive/DiveScene'
import { ChimneySmoke } from './ChimneySmoke'
import { inQuad, place } from '../dive/hit'
import type { Dive } from '../dive/useDive'
import { BLEED } from '../bleed'
import { MOBILE, art } from '../mobile'
import { scroll } from '../scroll'

// Monitor glass corners as fractions of the image, clockwise from top-left (measured from layer-fg.png, outset 3 px into the bezel).
export const CORNERS: Quad = [
  [0.5733, 0.616],
  [0.647, 0.623],
  [0.6456, 0.7171],
  [0.5715, 0.7033],
]

// a phone's cover crop is centred on image x .5 + PAN: the monitor (x .57–.65) would otherwise be cut by the right edge
const PAN = 0.03
export const MEADOW: DiveConfig = {
  layers: [
    { url: art('layer-sky.webp?v=5'), exponent: 0.28, kind: 'sky', mirror: true },
    { url: art('layer-mtn.webp?v=11'), exponent: 0.4, kind: 'mtn' },
    { url: art('layer-mid.webp?v=9'), exponent: 0.55, kind: 'mid', ground: [0.55, 1, 0.7, 0.9] },
    { url: art('layer-fg.webp'), exponent: 1.0, kind: 'fg' },
  ],
  backplate: art('landing-4k.webp'),
  lake: '/assets/mask-lake.png?v=2',
  detail: {
    url: '/assets/fg-detail.webp',
    rect: [0.5592744252873563, 0.5952969348659004, 0.6601508620689654, 0.7565485312899106],
    sourceScale: 4.915254237288136,
  },
  targets: [{ id: 'monitor', quad: CORNERS }],
  focusTargetId: 'monitor',
  cover: 'all',
  // name + subtitle are one texture on the sky plane, the subtitle directly below and left-aligned to the name: one transform,
  // so they share parallax, zoom, DoF and fade, and the peak occludes the tail of "Gabis". sub.cap/sub.gap are multiples of `cap`.
  nameTexture: {
    text: 'Ethan Gabis',
    font: '800 "Heebo"',
    color: '#E8262F',
    x: 0.035,
    baseline: 0.205,
    cap: 0.155,
    behindLayerIndex: 1,
    sub: {
      text: 'Product designer and developer',
      font: '500 "Heebo"',
      color: '#ffffff',
      cap: 0.18,
      gap: 0.28,
    },
    // portrait: "Ethan" / "Gabis" stacked in the sky wedge left of the peak, the tail of "Gabis" behind it; the peak's left
    // silhouette measured from layer-mtn.webp (row, x) — its tip is at row .07, so the block can only sit this far up
    portrait: {
      x: 0.06,
      baseline: 0.165,
      cap: 0.062,
      lineGap: 1.15,
      peak: [
        [0.069, 0.569],
        [0.093, 0.557],
        [0.116, 0.544],
        [0.139, 0.535],
        [0.162, 0.517],
        [0.185, 0.505],
        [0.208, 0.49],
        [0.231, 0.462],
        [0.255, 0.444],
        [0.28, 0.42],
      ],
    },
  },
  straighten: { start: MOBILE ? 0.3 : 0.6, end: 1 }, // a portrait crop starts with the monitor at its right edge, so it is centred earlier
  dofMagnification: 1,
  pan: MOBILE ? PAN : 0,
}
// The landing. `screen` is what lives on the monitor glass — the House scene, so p=1 here IS the house at p=0.
// Clicking the projected glass is the scroll's twin: it tweens the same progress, so the handoff at p≥0.995 is unchanged.
export function Meadow({
  dive,
  screen,
  mobile,
  on,
}: {
  dive: Dive
  screen: ReactNode
  mobile: boolean
  on: boolean
}) {
  const hint = useRef<HTMLDivElement>(null),
    glass = useRef<HTMLDivElement>(null),
    box = useRef<HTMLButtonElement>(null)
  const [hover, setHover] = useState(false)
  const hov = useRef(hover)
  hov.current = hover
  const press = useRef(0) // mousedown feedback: 60 ms of extra sheen, so a click reads before the dive starts
  const enter = () => {
    if (scroll.level !== 'desert') scroll.tween(1)
  }
  useEffect(() => {
    dive.engine.current?.setPan(mobile ? PAN : 0)
  }, [mobile]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(
    () =>
      dive.onFrame(({ p }) => {
        hint.current!.style.opacity = String(1 - smooth(0, 0.12, p))
        glass.current!.style.setProperty(
          '--glass',
          String(
            (1 - smooth(0.85, 0.97, p)) * (performance.now() < press.current ? 1.15 : hov.current ? 1.1 : 1),
          ),
        )
        const q = dive.engine.current!.projectQuad('monitor'),
          xs = q.map(c => c[0]),
          ys = q.map(c => c[1])
        place(box.current!, xs, ys) // the keyboard stand-in tracks the glass; the pointer is hit-tested against the quad itself
      }),
    [dive.onFrame],
  ) // eslint-disable-line react-hooks/exhaustive-deps

  // only while the meadow owns the wheel: parked at p=1 behind the desert it must ignore the pointer entirely
  useEffect(() => {
    const on = (x: number, y: number) =>
      scroll.level === 'meadow' &&
      !!dive.engine.current &&
      inQuad(dive.engine.current.projectQuad('monitor'), x, y, 6)
    const onMove = (e: PointerEvent) => {
      const h = !MOBILE && on(e.clientX, e.clientY + BLEED.top)
      if (h !== hov.current) setHover(h)
    } // no hover under a finger
    // a click (or tap) ANYWHERE on the meadow dives in — not only the glass; the crumb/pills keep their own clicks
    const onClick = (e: MouseEvent) => {
      if (e.detail && scroll.level !== 'desert' && !(e.target as HTMLElement).closest?.('button, a')) enter()
    }
    const onDown = (e: PointerEvent) => {
      if (on(e.clientX, e.clientY + BLEED.top)) press.current = performance.now() + 60
    }
    addEventListener('pointermove', onMove, { passive: true })
    addEventListener('pointerdown', onDown, { passive: true })
    addEventListener('click', onClick)
    return () => {
      removeEventListener('pointermove', onMove)
      removeEventListener('pointerdown', onDown)
      removeEventListener('click', onClick)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <DiveScene
      dive={dive}
      on={on}
      style={{ cursor: 'pointer' }}
      before={<ChimneySmoke dive={dive} />}
      overlays={[
        {
          id: 'monitor',
          node: (
            <>
              {screen}
              <div className="glass" ref={glass} />
            </>
          ),
        },
      ]}
    >
      <div className="hint" ref={hint}>
        {mobile ? 'Swipe up to step into the screen' : 'Scroll or click to step into the screen'}
      </div>
      <button
        ref={box}
        className="hit"
        tabIndex={dive.p < 0.99 ? 0 : -1}
        onClick={enter}
        aria-label="Enter the screen: the desert"
      />
    </DiveScene>
  )
}
