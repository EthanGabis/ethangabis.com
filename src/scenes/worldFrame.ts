import { bounds, centroid, clamp } from '../dive/math'
import type { WorldFrame } from '../worlds/shared'

const REACH = 0.3 // the page's box is 160% of the scene, so it covers the screen while it moves this far at most

// A page stands behind its glass at full size and only moves: its middle follows the middle of the glass, as far as it
// still covers all of the glass that is in view.
export function worldFrame(quad: number[][], [width, height]: [number, number], p: number): WorldFrame {
  const [cx, cy] = centroid(quad)
  const { left, top, right, bottom } = bounds(quad)
  const follow = (middle: number, size: number, from: number, to: number) => {
    const low = Math.max(Math.min(to, size) - size, -REACH * size),
      high = Math.min(Math.max(from, 0), REACH * size)
    return clamp(middle - size / 2, low, high)
  }
  const x = follow(cx, width, left, right),
    y = follow(cy, height, top, bottom)
  return { p, at: [x, y], box: [left - x, top - y, right - x, bottom - y] }
}
