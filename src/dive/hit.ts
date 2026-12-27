// Hit-tests for click navigation. Screen-space quads, clockwise from top-left, y down; `out` is px of slop, outset from
// the centroid (the same trick Desert uses to overdraw a glass quad).
export const centroid = (q: number[][]) => [
  q.reduce((a, c) => a + c[0] / 4, 0),
  q.reduce((a, c) => a + c[1] / 4, 0),
]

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

// Park a keyboard stand-in on a projected quad's box. Writes only what changed: this runs every frame, and an unchanged
// width/height must not dirty layout. no rect reads here — the numbers come from the engine's own projection.
export function place(el: HTMLElement | null | undefined, xs: number[], ys: number[]) {
  if (!el) return
  const x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    h = Math.max(...ys) - y
  const t = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`,
    ws = `${w.toFixed(1)}px`,
    hs = `${h.toFixed(1)}px`
  if (el.style.transform !== t) el.style.transform = t
  if (el.style.width !== ws) el.style.width = ws
  if (el.style.height !== hs) el.style.height = hs
}
