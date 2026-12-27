import { useEffect, useEffectEvent, useRef, type ReactNode } from 'react'
import { BLEED } from '../bleed'
import type { DiveConfig, Quad } from '../dive/config'
import { DiveScene } from '../dive/DiveScene'
import { inQuad, place } from '../dive/hit'
import { smooth } from '../dive/math'
import type { Dive } from '../dive/useDive'
import { listen } from '../listen'
import { MOBILE, art } from '../mobile'
import { scroll } from '../scroll'
import { ChimneySmoke } from './ChimneySmoke'

// Monitor glass corners as fractions of the image, clockwise from top-left (3 px into the frame around it).
const CORNERS: Quad = [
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

interface Props {
  dive: Dive
  screen: ReactNode // on the monitor: the desert, so the end of this dive is the start of the next one
  mobile: boolean
  shown: boolean
}

// The landing: a man at his desk in the mountains. A click anywhere dives into his monitor, by the same progress as a scroll.
export function Meadow({ dive, screen, mobile, shown }: Props) {
  const { engine, onFrame } = dive
  const hint = useRef<HTMLDivElement>(null),
    glass = useRef<HTMLDivElement>(null),
    button = useRef<HTMLButtonElement>(null)
  const hover = useRef(false)
  const pressedUntil = useRef(0) // the glass answers a press at once, before the dive starts

  const enter = () => {
    if (scroll.level !== 'desert') scroll.tween(1)
  }
  useEffect(() => {
    engine.current?.setPan(mobile ? PAN : 0)
  }, [engine, mobile])

  useEffect(
    () =>
      onFrame(({ p }) => {
        hint.current!.style.opacity = String(1 - smooth(0, 0.12, p))
        const light = performance.now() < pressedUntil.current ? 1.15 : hover.current ? 1.1 : 1
        glass.current!.style.setProperty('--glass', String((1 - smooth(0.85, 0.97, p)) * light))
        place(button.current, engine.current!.projectQuad('monitor'))
      }),
    [engine, onFrame],
  )

  const isOnGlass = (ev: PointerEvent) =>
    scroll.level === 'meadow' &&
    !!engine.current &&
    inQuad(engine.current.projectQuad('monitor'), ev.clientX, ev.clientY + BLEED.top, 6)
  const onMove = useEffectEvent((ev: PointerEvent) => {
    hover.current = !MOBILE && isOnGlass(ev)
  })
  const onDown = useEffectEvent((ev: PointerEvent) => {
    if (isOnGlass(ev)) pressedUntil.current = performance.now() + 60
  })
  const onClick = useEffectEvent((ev: MouseEvent) => {
    // detail 0: a button that the keyboard pressed
    if (ev.detail && !(ev.target as Element).closest?.('button, a')) enter()
  })
  useEffect(
    () =>
      listen({
        pointermove: ev => onMove(ev),
        pointerdown: ev => onDown(ev),
        click: ev => onClick(ev),
      }),
    [],
  )

  return (
    <DiveScene
      dive={dive}
      shown={shown}
      style={{ cursor: 'pointer' }}
      before={<ChimneySmoke dive={dive} />}
      overlays={[
        {
          id: 'monitor',
          mode: 'map',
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
        ref={button}
        className="hit"
        tabIndex={dive.p < 0.99 ? 0 : -1}
        onClick={enter}
        aria-label="Enter the screen: the desert"
      />
    </DiveScene>
  )
}
