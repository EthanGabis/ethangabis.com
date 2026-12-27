import type { DiveConfig } from '../dive/config'
import { art } from '../mobile'
import { PROJECTS } from '../projects'
import { PASS } from '../worlds/shared'
import { FAR, follow, GAP, HOME, NAMES, offset, SEATS, STAMPS } from './field'

// The desert has three planes, back to front: the sky, the dunes and the computers. When the view slides from stop to stop,
// the far planes slide less.
const RIDGE_TOP = 0.463 // the ridge's highest row
const MOON = { cx: 0.4919, cy: 0.23186, r: 0.03183 }
const SKY_SCALE = 1.06 // the sky is drawn larger than the frame, which gives it a margin
const inSky = (v: number) => 0.5 + (v - 0.5) * SKY_SCALE
// The sky goes on as its own reflection. It slides so little that the reflected moon never comes up.
const SKY_PAN = Math.min(0.6, 0.34 / Math.max(offset(PROJECTS.length - 1), 0.01))
// The dunes are a floor: their exponent grows from the ridge to the feet of the back computers, so the ground under a
// computer moves with it.
const DUNES: [number, number, number, number] = [0.45, 1, 0.53, 0.7]
const COMPUTERS = 2 // the index of their plane
// every glass is square to the viewer when the dive reaches its cover
const STRAIGHTEN = { start: 0.4, end: PASS[0] - 0.02 }

export const DESERT: DiveConfig = {
  layers: [
    {
      url: art('desert/desert-plane-sky.webp'),
      mirror: true,
      exponent: 0.22,
      preScale: SKY_SCALE,
      amp: 0.1,
      stars: true,
      pan: SKY_PAN,
      moon: { cx: inSky(MOON.cx), cy: inSky(MOON.cy), r: MOON.r * SKY_SCALE },
    },
    {
      url: art('desert/desert-plane-dunes.webp'),
      mirror: true,
      exponent: 0.6,
      amp: 0.5,
      pan: FAR,
      ground: DUNES,
    },
    { url: art('desert/desert-plane-computers.webp'), exponent: 1, amp: 1, stamps: STAMPS },
  ],
  backplate: art('desert/desert-empty.webp'),
  plateLayer: COMPUTERS,
  wide: true,
  targets: SEATS.map(({ id, quad, radius, size }) => ({
    id,
    quad,
    radius,
    coverSize: size,
    layer: COMPUTERS,
    straighten: STRAIGHTEN,
  })),
  focusTargetId: HOME,
  straighten: STRAIGHTEN,
  horizon: RIDGE_TOP,
  overscan: 1.08,
  dofMagnification: 1,
  parallax: 0.01,
  lift: 0.054, // room for the text under the computers
  marks: {
    fonts: ['700 40px "Instrument Sans"', '500 40px "JetBrains Mono"'],
    words: NAMES,
    stops: PROJECTS.length,
    gap: GAP,
    pan: FAR,
    follow,
  },
}
