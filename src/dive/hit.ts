import { bounds, centroid } from './math'

// Hit-tests for click navigation. Screen-space quads, clockwise from top-left, y down; `out` is px of slop, outset from
// the centroid.
export function inQuad(q: number[][], x: number, y: number, out = 0) {
  if (out) {
    const [cx, cy] = centroid(q)
    q = q.map(([qx, qy]) => [qx + Math.sign(qx - cx) * out, qy + Math.sign(qy - cy) * out])
  }
  return q.every((a, i) => {
    const b = q[(i + 1) % 4]
    return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0
  })
}

// a straightened cover carries ≤ 7 px of skew at PASS[0], so its own box is the hit area — no second projection
export const inBox = (el: Element | null | undefined, x: number, y: number, out = 6) => {
  const r = el?.getBoundingClientRect()
  return !!r && x >= r.left - out && x <= r.right + out && y >= r.top - out && y <= r.bottom + out
}

// Puts a button for the keyboard on a projected quad. It runs in every frame, so it reads no layout and writes only what
// has changed.
export function place(el: HTMLElement | null | undefined, quad: number[][]) {
  if (!el) return
  const { left, top, right, bottom } = bounds(quad)
  const next = {
    transform: `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`,
    width: `${(right - left).toFixed(1)}px`,
    height: `${(bottom - top).toFixed(1)}px`,
  }
  for (const key of ['transform', 'width', 'height'] as const)
    if (el.style[key] !== next[key]) el.style[key] = next[key]
}
