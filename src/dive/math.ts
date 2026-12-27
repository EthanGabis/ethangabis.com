// Easing curves, and the plane geometry behind the camera: homographies (3x3, row-major), clipping and rounded quads.
export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1)
  return t * t * (3 - 2 * t)
}
export const easeIn = (p: number) => {
  if (p >= 0.08) return p
  const t = p / 0.08
  return p * t * (2 - t)
}
// A critically damped spring towards 0, solved exactly for this step, so the frame rate does not change the movement.
// x: distance from the goal, v: speed, k: stiffness (1/s), dt: seconds
export const springStep = (x: number, v: number, k: number, dt: number): [number, number] => {
  const c = v + k * x,
    decay = Math.exp(-k * dt)
  return [(x + c * dt) * decay, (v - k * c * dt) * decay]
}
// linear interpolation in a [key, value] table sorted by key, clamped at the ends
export const lerpTable = (tab: [number, number][], k: number) => {
  if (k <= tab[0][0]) return tab[0][1]
  for (let i = 1; i < tab.length; i++)
    if (k <= tab[i][0]) {
      const [a, va] = tab[i - 1],
        [b, vb] = tab[i]
      return va + ((vb - va) * (k - a)) / (b - a)
    }
  return tab[tab.length - 1][1]
}

export type M3 = number[]
// the inverse, up to a scale
const adj = (m: M3): M3 => [
  m[4] * m[8] - m[5] * m[7],
  m[2] * m[7] - m[1] * m[8],
  m[1] * m[5] - m[2] * m[4],
  m[5] * m[6] - m[3] * m[8],
  m[0] * m[8] - m[2] * m[6],
  m[2] * m[3] - m[0] * m[5],
  m[3] * m[7] - m[4] * m[6],
  m[1] * m[6] - m[0] * m[7],
  m[0] * m[4] - m[1] * m[3],
]
const mul = (a: M3, b: M3): M3 => {
  const c: M3 = []
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      c[3 * i + j] = a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j]
  return c
}
// takes the four corners of the projective basis to four points
function basisToPoints(p: number[][]): M3 {
  const m = [p[0][0], p[1][0], p[2][0], p[0][1], p[1][1], p[2][1], 1, 1, 1]
  const a = adj(m),
    v = [p[3][0], p[3][1], 1]
  const s = [
    a[0] * v[0] + a[1] * v[1] + a[2] * v[2],
    a[3] * v[0] + a[4] * v[1] + a[5] * v[2],
    a[6] * v[0] + a[7] * v[1] + a[8] * v[2],
  ]
  return mul(m, [s[0], 0, 0, 0, s[1], 0, 0, 0, s[2]])
}
const norm = (m: M3) => m.map(x => x / m[8])
export const warp = (H: M3, q: number[]) => {
  const w = H[6] * q[0] + H[7] * q[1] + H[8]
  return [(H[0] * q[0] + H[1] * q[1] + H[2]) / w, (H[3] * q[0] + H[4] * q[1] + H[5]) / w]
}
export const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]
// the homography that takes the quad `from` to the quad `to`
export const quadToQuad = (from: number[][], to: number[][]) =>
  norm(mul(basisToPoints(to), adj(basisToPoints(from))))
export const boxQuad = (w: number, h: number, x = 0, y = 0) => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
]
export const centroid = (q: number[][]): [number, number] => [
  q.reduce((sum, c) => sum + c[0] / 4, 0),
  q.reduce((sum, c) => sum + c[1] / 4, 0),
]
// mean width and height of a quad whose sides are nearly parallel
export const quadSize = (q: number[][]) => [
  (q[1][0] - q[0][0] + q[2][0] - q[3][0]) / 2,
  (q[3][1] - q[0][1] + q[2][1] - q[1][1]) / 2,
]
export const bounds = (q: number[][]) => {
  const xs = q.map(c => c[0]),
    ys = q.map(c => c[1])
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }
}
export const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)
export const area = (q: number[][]) =>
  Math.abs(
    q.reduce((a, c, i) => {
      const n = q[(i + 1) % q.length]
      return a + c[0] * n[1] - n[0] * c[1]
    }, 0),
  ) / 2
// the part of a polygon that is inside the viewport (Sutherland-Hodgman)
export function clipRect(pts: number[][], w: number, h: number) {
  let out = pts
  for (const [axis, lim, keepBelow] of [
    [0, 0, false],
    [0, w, true],
    [1, 0, false],
    [1, h, true],
  ] as const) {
    const inp = out
    out = []
    for (let i = 0; i < inp.length; i++) {
      const a = inp[i],
        b = inp[(i + 1) % inp.length]
      const ia = keepBelow ? a[axis] <= lim : a[axis] >= lim,
        ib = keepBelow ? b[axis] <= lim : b[axis] >= lim
      const x = () => {
        const t = (lim - a[axis]) / (b[axis] - a[axis])
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
      }
      if (ia && ib) out.push(b)
      else if (ia) out.push(x())
      else if (ib) {
        out.push(x())
        out.push(b)
      }
    }
  }
  return out
}

// the glass with CRT corners: each corner of the quad replaced by a 5-segment arc of radius r[i] (image-width fractions), in
// square units (y / aspect) so the arcs are round on the plate; k scales every radius (the focus straightens to sharp corners)
export function roundQuad(q: number[][], r: number[], aspect: number, k: number) {
  const P = q.map(([x, y]) => [x, y / aspect]),
    out: number[][] = []
  for (let i = 0; i < 4; i++) {
    const p = P[i],
      a = P[(i + 3) % 4],
      b = P[(i + 1) % 4]
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]),
      lb = Math.hypot(b[0] - p[0], b[1] - p[1])
    const u = [(a[0] - p[0]) / la, (a[1] - p[1]) / la],
      v = [(b[0] - p[0]) / lb, (b[1] - p[1]) / lb]
    const th = Math.acos(Math.min(1, Math.max(-1, u[0] * v[0] + u[1] * v[1]))),
      tan = Math.tan(th / 2)
    const rr = Math.min(r[i] * k, (Math.min(la, lb) / 2) * tan)
    if (rr < 1e-6) {
      out.push(p)
      continue
    }
    const t = rr / tan,
      d = rr / Math.sin(th / 2),
      m = [u[0] + v[0], u[1] + v[1]],
      ml = Math.hypot(m[0], m[1])
    const c = [p[0] + (m[0] / ml) * d, p[1] + (m[1] / ml) * d]
    const a0 = Math.atan2(p[1] + u[1] * t - c[1], p[0] + u[0] * t - c[0]),
      a1 = Math.atan2(p[1] + v[1] * t - c[1], p[0] + v[0] * t - c[0])
    let da = a1 - a0
    if (da > Math.PI) da -= 2 * Math.PI
    if (da < -Math.PI) da += 2 * Math.PI
    for (let s = 0; s <= 5; s++) {
      const ang = a0 + (da * s) / 5
      out.push([c[0] + rr * Math.cos(ang), c[1] + rr * Math.sin(ang)])
    }
  }
  return out.map(([x, y]) => [x, y * aspect])
}
