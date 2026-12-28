import type { Mark, Quad, Stamp } from '../dive/config'
import { centroid, clamp, quadSize } from '../dive/math'
import { nameOf, PROJECTS, type Computer, type Project } from '../projects'

// Where the projects stand. The desert is one painting that goes on to both sides as its own reflection. Every GAP of its width
// there is a stop with one project: one of the three painted computers, or a group of two or three. The first project stands in
// the middle of the painting and the others follow to the right, so a new one never moves those that are there.
const W = 3840,
  H = 2160
export const GAP = 0.32
type R4 = [number, number, number, number]
type Body = { quad: Quad; radius: R4; box: R4; foot: number }
// The painted computers, measured on the 4K plane: glass (clockwise from the top left) and box (with its shadow) in fractions of
// the frame, corner radii in 4K px, foot: the row where the keyboard ends.
const BODIES: Record<'left' | 'front' | 'right', Body> = {
  left: {
    quad: [
      [0.15994, 0.55422],
      [0.24769, 0.55082],
      [0.24842, 0.67027],
      [0.16207, 0.67645],
    ],
    radius: [20.0, 33.1, 33.7, 32.3],
    box: [0.062, 0.524, 0.306, 0.862],
    foot: 0.786,
  },
  front: {
    quad: [
      [0.43689, 0.60039],
      [0.5417, 0.59921],
      [0.54166, 0.74323],
      [0.43705, 0.74566],
    ],
    radius: [27.7, 37.2, 39.9, 38.8],
    box: [0.32, 0.565, 0.6635, 0.95],
    foot: 0.884,
  },
  right: {
    quad: [
      [0.75834, 0.55115],
      [0.84602, 0.54955],
      [0.84626, 0.66856],
      [0.75964, 0.67151],
    ],
    radius: [19.8, 35.3, 35.4, 29.3],
    box: [0.666, 0.524, 0.92, 0.832],
    foot: 0.783,
  },
}
const TOP = 0.033 // from the glass up to the top of the case, for a body at its own size
// One computer: the painted ones in turn, each at its own depth. Two: one a little behind the other. Three: the middle one in front.
type Place = { body: keyof typeof BODIES; dx: number; foot: number; k: number }
const ONE: Place[] = [
  { body: 'front', dx: 0, foot: 0.884, k: 1 },
  { body: 'right', dx: 0, foot: 0.783, k: 1 },
  { body: 'left', dx: 0, foot: 0.786, k: 1 },
]
const TWO: Place[] = [
  { body: 'left', dx: -0.076, foot: 0.79, k: 0.86 },
  { body: 'front', dx: 0.056, foot: 0.872, k: 0.8 },
]
const THREE: Place[] = [
  { body: 'left', dx: -0.13, foot: 0.775, k: 0.78 },
  { body: 'front', dx: 0, foot: 0.884, k: 0.82 },
  { body: 'right', dx: 0.125, foot: 0.775, k: 0.78 },
]
const placeOf = (stop: number, i: number, count: number) =>
  count > 1 ? (count > 2 ? THREE : TWO)[i] : ONE[stop % ONE.length]

// the measured quads sit on the glass edge; overdraw by OUT px (at 4K) so no source glass shows at the antialiased slot edge at any zoom
const OUT = 2
const outset = (q: Quad): Quad => {
  const [cx, cy] = centroid(q)
  return q.map(([x, y]) => [x + (Math.sign(x - cx) * OUT) / W, y + (Math.sign(y - cy) * OUT) / H]) as Quad
}
// each cover is composed in a fixed logical box of the glass's own aspect, mapped 1:1 onto it
const COVER_W = 560
const coverSize = (q: Quad): [number, number] => {
  const [w, h] = quadSize(q)
  return [COVER_W, Math.round((COVER_W * h * H) / (w * W))]
}

export interface Seat {
  id: string
  c: Computer
  project: Project
  stop: number
  grouped: boolean // it has neighbours of the same project
  quad: Quad
  radius: R4
  size: [number, number]
  stamp: Stamp
  top: number // the row of the top of its case
  x: number // the pan that centres it
}
export const offset = (stop: number) => stop * GAP // how far a stop is from the painting's middle: the pan that centres it
export const SEATS: Seat[] = PROJECTS.flatMap((project, stop) =>
  project.computers.map((c, i, all) => {
    const { body, dx, foot, k } = placeOf(stop, i, all.length),
      b = BODIES[body]
    const from: [number, number] = [centroid(b.quad)[0], b.foot],
      to: [number, number] = [0.5 + offset(stop) + dx, foot]
    const quad = b.quad.map(([x, y]) => [to[0] + (x - from[0]) * k, to[1] + (y - from[1]) * k]) as Quad
    return {
      id: c.id,
      c,
      project,
      stop,
      grouped: all.length > 1,
      quad: outset(quad),
      radius: b.radius.map(r => (r * k) / W) as R4,
      size: coverSize(quad),
      stamp: { box: b.box, from, to, k },
      top: Math.min(quad[0][1], quad[1][1]) - TOP * k,
      x: offset(stop) + dx,
    }
  }),
)
export const seat = (id: string) => SEATS.find(s => s.id === id)!
// the computer that a dive enters if none was chosen: the one in front
export const firstOf = (stop: number) =>
  SEATS.filter(s => s.stop === stop).reduce((a, b) => (b.stamp.to[1] > a.stamp.to[1] ? b : a))
export const HOME = firstOf(0).id
export const STAMPS = SEATS.map(s => s.stamp).sort((a, b) => a.to[1] - b.to[1]) // back to front

// The names stand in the sky behind the ridge, and move with the far dunes. Each one stands clear of the highest part of
// the ridge in front of it, which hides no more than the tail of a g, and above the top of its own computer. RIDGE: the ridge's row at 33 even steps across the painting.
export const FAR = 0.92
const RIDGE = [
  0.566, 0.559, 0.558, 0.563, 0.561, 0.552, 0.549, 0.546, 0.539, 0.536, 0.536, 0.543, 0.54, 0.528, 0.499,
  0.49, 0.473, 0.46, 0.474, 0.488, 0.482, 0.502, 0.526, 0.538, 0.549, 0.557, 0.55, 0.542, 0.539, 0.544, 0.553,
  0.561, 0.563,
]
const ridge = (x: number) => {
  const m = Math.abs(((x % 2) + 2) % 2),
    u = (m > 1 ? 2 - m : m) * 32,
    i = Math.min(31, Math.floor(u))
  return RIDGE[i] + (RIDGE[i + 1] - RIDGE[i]) * (u - i)
}
const base = (stop: number, dx: number) => {
  const x = 0.5 + FAR * (offset(stop) + dx)
  return Math.min(
    ...[-0.1, -0.05, 0, 0.05, 0.1].map(d => ridge(x + d) - 0.022),
    ...SEATS.filter(s => s.stop === stop).map(s => s.top - 0.012),
  )
}
const name = (stop: number, paint: Mark['paint'], live?: boolean): Mark => {
  // sink: how far it goes down until the ground hides all of it
  const x = 0.5 + FAR * offset(stop),
    cap = PROJECTS[stop].cap ?? 0.069,
    baseline = base(stop, 0)
  return {
    x,
    cap,
    baseline,
    sink: Math.max(...[-0.1, -0.05, 0, 0.05, 0.1].map(d => ridge(x + d))) + 0.015 - (baseline - cap * 1.25),
    paint,
    live,
  }
}
const OWN = SEATS.filter(s => s.c.mark)
export const NAMES: Mark[] = [
  ...PROJECTS.map((p, i) => name(i, nameOf(p))),
  ...OWN.map(s => name(s.stop, s.c.mark!, s.c.liveMark)),
] // one for each stop, then those in a computer's own style
export const ownName = (id: string) => {
  const i = OWN.findIndex(s => s.id === id)
  return i < 0 ? -1 : PROJECTS.length + i
}
// Where one stop fills the screen, a group is wider than it, so the name and the text go with the computer that is in the middle.
export const narrow = (vis: number) => vis <= GAP * 1.6 // vis: the part of the painting's width that the window shows
export const drift = (stop: number, pan: number, vis: number) => {
  if (!narrow(vis)) return 0
  const xs = SEATS.filter(s => s.stop === stop).map(s => s.x - offset(stop))
  return clamp(pan - offset(stop), Math.min(...xs), Math.max(...xs))
}
export const follow = (stop: number, pan: number, vis: number): [number, number] => {
  const d = drift(stop, pan, vis)
  return [FAR * d, d ? base(stop, d) - base(stop, 0) : 0]
}
