// The one scroll. No native scrolling: wheel, touch, keys and clicks all move a virtual progress 0..1 that exactly one
// level's sink is bound to at a time (the App re-binds on level changes). Under the hand p follows one to one, with no
// smoothing. When the hand lets go, p glides on to the next stop at the speed it had. One gesture is one step: it never
// passes a stop, and the momentum a trackpad still sends is ignored. Pushing past either end calls the edge hook.
import { REDUCED } from './reduced'

export type Level = 'meadow' | 'desert'

// Every number the feel depends on, in one place.
export const MOTION = {
  travel: 1300, // px of trackpad travel for a full dive (p 0 → 1)
  finger: 480, // px of finger travel for the same: a thumb's reach, two thirds of a phone's height
  flick: 0.25, // px per ms: a finger that leaves faster than this goes on in its direction, however short its way was
  throw: 1.8, // progress per second, max, that a finger can give the glide
  spring: 3.8, // 1/s — the critically damped glide onto a stop (a full dive ≈ 2 s), starting at the hand's speed
  land: [0.4, 4.5], // in the last 40% of the way the spring grows this much stiffer: the same speed, without the long slow end
  hurry: 14, // 1/s — the end of a glide when someone already taps on what is coming
  notch: 0.35, // progress per second that one more mouse notch adds to the glide
  vmax: 1.3, // progress per second, max
  commit: 0.1, // the share of the way to the next stop after which letting go goes on; before it, it goes back
  quiet: 45, // ms without a wheel event: the hand is off
  gap: 160, // ms without a wheel event: the next one starts a new gesture
  notchGap: 320, // ms — the same for a mouse wheel, whose notches are further apart
  spin: 900, // ms a stop holds against a mouse wheel that never pauses
  near: 0.06, // this close to its stop, a glide lets a new gesture carry on past it
  dtMax: 0.05, // s — a dropped frame must not teleport p
  kick: 0.8, // progress per second a click starts its glide with (less for a short way): it answers at once
  keyStep: 0.25, // ↓/↑/Space/PageDn
}

const clamp = (v: number, a = 0, b = 1) => Math.min(Math.max(v, a), b)
const landing = (left: number) => {
  const t = clamp(1 - left / MOTION.land[0])
  return MOTION.spring + MOTION.land[1] * t * t * (3 - 2 * t)
}
const inOutQuint = (t: number) => (t < 0.5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2)

type Dir = -1 | 1
type Tween = { from: number; to: number; t0: number; ms: number }
let p = 0,
  vel = 0 // progress, and progress per second
let level: Level | null = null,
  locked = false,
  stops = [0, 1]
let sink: ((p: number) => void) | null = null,
  edge: ((dir: Dir) => void) | null = null
let tw: Tween | null = null,
  goal: number | null = null // what moves p when the hand does not: a click's tween, or the glide
let pending = 0,
  dir: Dir = 1,
  lastIn = -1e9,
  holding = false // px since the last frame; a finger on the glass
let fast = false // the glide is asked to hurry
let spent = false,
  spentAt = 0 // this gesture has done its step: the rest of it (a trackpad's own momentum) is ignored
let thrown: Dir | 0 = 0 // the finger left with a flick, this way
let ahead = 0,
  catching = false // px a finger moved before there was a scene; p is on its way to that finger
let early = 0 // asked for before there was a scene to move: done as soon as there is one
let last = performance.now()

const next = (from: number, d: Dir) =>
  d > 0 ? stops.find(s => s > from + 1e-4) : stops.findLast(s => s < from - 1e-4)
const spend = () => {
  spent = true
  spentAt = performance.now()
  pending = 0
}
// the hand let go between two stops: on to the next one, or back if it hardly moved
const settle = () => {
  if (stops.some(s => Math.abs(s - p) < 1e-4)) return
  const a = next(p, -dir as Dir) ?? p,
    b = next(p, dir) ?? p
  goal = thrown ? (thrown === dir ? b : a) : Math.abs(p - a) / Math.abs(b - a) > MOTION.commit ? b : a
  thrown = 0
  if (REDUCED) {
    p = goal
    goal = null
    vel = 0
    sink?.(p)
  }
}

// One loop, always running and registered before any engine's, so a frame is drawn with the input that arrived for it.
function step(now: number) {
  requestAnimationFrame(step)
  const dt = clamp((now - last) / 1000, 0.001, MOTION.dtMax),
    was = p
  last = now
  if (tw) {
    const t = Math.min((now - tw.t0) / tw.ms, 1)
    p = clamp(tw.from + (tw.to - tw.from) * inOutQuint(t))
    vel = (p - was) / dt
    if (t >= 1) {
      tw = null
      vel = 0
    }
  } else if (goal != null) {
    // the exact solution of the spring for this frame, so the frame rate hardly changes it
    const x = p - goal,
      k = fast ? MOTION.hurry : landing(Math.abs(x)),
      c = vel + k * x,
      e = Math.exp(-k * dt)
    p = clamp(goal + (x + c * dt) * e)
    vel = (vel - k * c * dt) * e
    if (Math.abs(p - goal) < 8e-4 || x > 0 !== p > goal) {
      p = goal
      goal = null
      vel = 0
      if (mouse && now - lastIn < MOTION.notchGap) spend()
    } // a wheel that still turns stops here too
  } else if (pending) {
    // the hand: one to one, up to the next stop
    // a finger holds the picture, so nothing limits it; a trackpad's violent flick waits its turn instead of a jump
    const most = touching ? 1 : MOTION.vmax * dt,
      d = clamp(pending / MOTION.travel, -most, most) * (catching ? Math.min(1, 14 * dt) : 1),
      stop = next(p, dir)
    pending -= d * MOTION.travel
    if (catching) catching = Math.abs(pending) > 4
    else if (Math.abs(pending) < 0.01) pending = 0
    if (stop == null) {
      pending = 0
      edge?.(dir)
    } // already at the end: the level around or inside this one takes over
    else {
      p = dir > 0 ? Math.min(p + d, stop) : Math.max(p + d, stop)
      if (holding || !touching) vel = clamp(vel * 0.6 + ((p - was) / dt) * 0.4, -MOTION.vmax, MOTION.vmax)
      if (p === stop) {
        vel = 0
        spend()
      }
    }
  } else if (!holding && now - lastIn > MOTION.quiet) settle()
  if (goal == null) fast = false
  if (p !== was) sink?.(p)
}
requestAnimationFrame(step)

export const scroll = {
  get p() {
    return p
  },
  get level() {
    return level
  },
  // Re-binding the same level keeps its position and its motion.
  bind(l: Level, at: number, onP: (p: number) => void, onEdge: (dir: Dir) => void, at_stops = [0, 1]) {
    if (level !== l) {
      p = at
      tw = null
      goal = null
      vel = 0
      pending = 0
    }
    level = l
    stops = at_stops
    sink = onP
    edge = onEdge
    onP(p)
    if (holding && ahead > 0) {
      pending = ahead
      dir = 1
      catching = true
      early = 0
    } // the finger is still down: the picture comes to it
    ahead = 0
    if (early) {
      const to = early
      early = 0
      this.tween(to)
    }
    if (carry && performance.now() - carryAt < 300) {
      const d = carry
      carry = 0
      if (next(p, d) != null) notch(d)
    }
  },
  lock(on: boolean) {
    locked = on
    if (on) {
      tw = null
      goal = null
      vel = pending = 0
    }
  }, // inside a site the iframe owns the wheel
  // the last part of a movement, quickly: someone already reaches for what is there
  hurry() {
    const to = tw?.to ?? goal
    if (to == null || Math.abs(to - p) > 0.25) return
    tw = null
    goal = to
    fast = true
  },
  // A click's dive: the same glide as a swipe's. Input the other way takes over at once. With `ms`, a timed one (the measuring scripts).
  tween(v: number, ms?: number) {
    const to = clamp(v),
      d = Math.abs(to - p)
    if (!sink) {
      early = to
      return
    }
    if ((tw?.to ?? goal) === to) return this.hurry() // already on the way: a second tap must not start it again
    const v0 = Math.sign(vel) === Math.sign(to - p) ? Math.abs(vel) : 0
    pending = 0
    vel = 0
    goal = null
    tw = null
    if (REDUCED) {
      p = to
      sink?.(p)
      return
    }
    if (ms) {
      tw = { from: p, to, t0: performance.now(), ms }
      return
    }
    goal = to
    vel = Math.sign(to - p) * Math.max(v0, MOTION.kick * Math.min(1, d * 2))
  },
}

// the hand moved by px. While p already travels that way the hand has nothing to add; the other way, it takes over.
function drag(px: number) {
  if (locked || !sink || !px) return
  const d: Dir = px > 0 ? 1 : -1,
    to = tw?.to ?? goal
  if (to != null) {
    if (Math.sign(to - p) === d) {
      if (Math.abs(to - p) > MOTION.near) return spend()
      p = to
      sink(p)
    }
    tw = null
    goal = null
    vel = 0
  }
  if (d !== dir) pending = 0
  dir = d
  pending += px
}

// A mouse notch is coarse and sparse; a trackpad sends many small deltas at 60 Hz or more, and goes on by itself after the
// fingers leave. That momentum only ever shrinks: once it does, the gesture is over and the glide takes its speed.
const unit = (e: WheelEvent) => (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1)
let mouse = false,
  dyPrev = 0,
  peak = 0,
  falls = 0,
  floor = 0 // floor: the smallest delta since the momentum began
// A sideways wheel moves the row of computers: one gesture is one step, as everywhere. It goes out as the finger's `slide` does.
let row = 0,
  rowAt = -1e9,
  sideways = false,
  rowDone = false,
  rowT: ReturnType<typeof setTimeout> | undefined
function rowWheel(e: WheelEvent) {
  const now = performance.now(),
    fresh = now - Math.max(rowAt, lastIn) > MOTION.gap
  if (fresh) {
    sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.2
    row = 0
    rowDone = false
  }
  if (!sideways) return false
  rowAt = now
  if (rowDone || locked || level !== 'desert' || p > 0.01) return true
  if (fresh) slide('start', 0)
  row -= e.deltaX * unit(e)
  clearTimeout(rowT)
  const end = (v: number) => {
    rowDone = true
    slide('end', row, v)
  }
  if (Math.abs(row) > 90) end(Math.sign(row) * 700)
  else {
    slide('move', row)
    rowT = setTimeout(end, 90, 0)
  }
  return true
}
addEventListener(
  'wheel',
  e => {
    if (e.ctrlKey) return
    e.preventDefault()
    touching = false
    if (rowWheel(e)) return
    const px = e.deltaY * unit(e),
      dy = Math.abs(px)
    if (!dy) return
    const now = performance.now(),
      gap = now - lastIn,
      d: Dir = px > 0 ? 1 : -1
    lastIn = now
    if (e.deltaMode !== 0 || (dy >= 40 && gap >= 40)) mouse = true
    else if (dy < 20 || gap < 20) mouse = false
    const fresh =
      gap > (mouse ? MOTION.notchGap : MOTION.gap) ||
      (d !== dir && dy > 3) ||
      (mouse ? spent && now - spentAt > MOTION.spin : dy > floor * 2 + 6)
    if (fresh) {
      spent = false
      peak = 0
      falls = 0
      floor = dy
    }
    floor = Math.min(floor, dy)
    falls = dy < dyPrev ? falls + 1 : dy > dyPrev ? 0 : falls
    peak = Math.max(peak, dy)
    dyPrev = dy
    if (!sink && px > 0) early = 1
    if (spent || locked || !sink) return
    if (mouse) return notch(d, fresh)
    drag(px)
    if (falls >= 2 && dy < peak * 0.9 && goal == null && !tw) {
      settle()
      spend()
    }
  },
  { passive: false },
)

// one notch is one step, at once; more of them only make it faster. At the end of a level the notch belongs to the next
// level, which binds a moment later: `carry` keeps it until then.
let carry: Dir | 0 = 0,
  carryAt = 0
function notch(d: Dir, fresh = true) {
  const to = tw?.to ?? goal
  if (to != null && Math.sign(to - p) === d && (!fresh || Math.abs(to - p) > MOTION.near)) {
    tw = null
    goal = to
    vel = clamp(vel + d * MOTION.notch, -MOTION.vmax, MOTION.vmax)
    return
  }
  if (to != null && Math.sign(to - p) === d) {
    p = to
    sink?.(p)
  }
  tw = null
  dir = d
  const stop = next(p, d)
  if (stop == null) {
    goal = null
    vel = 0
    carry = d
    carryAt = performance.now()
    edge?.(d)
    return
  }
  if (REDUCED) {
    p = stop
    sink?.(p)
    return spend()
  }
  goal = stop
  vel = clamp((Math.sign(vel) === d ? vel : 0) + d * MOTION.notch, -MOTION.vmax, MOTION.vmax)
}

// touch: a drag, then the glide at the finger's own speed. The axis is locked by the first 8 px: a vertical drag is the
// dive, a horizontal one never touches p. It goes out as `slide` events for the desert's carousel: dx since the lock, and at
// the end the finger's speed in px/s. A vertical finger on a moving picture catches it where it is. A tap is neither; it
// arrives as a click.
export type Slide = { phase: 'start' | 'move' | 'end'; dx: number; v: number }
const slide = (phase: Slide['phase'], dx: number, v = 0) =>
  dispatchEvent(new CustomEvent<Slide>('slide', { detail: { phase, dx, v } }))
let touching = false // the last hand was a finger
let ty = 0,
  sx = 0,
  sy = 0,
  axis: 'h' | 'v' | null = null,
  trail: [number, number][] = [] // trail: the finger's last 80 ms
addEventListener(
  'touchstart',
  e => {
    if (e.touches.length > 1) return
    const t = e.touches[0]
    sx = t.clientX
    sy = ty = t.clientY
    axis = null
    holding = touching = true
    spent = false
    thrown = 0
    trail = [[e.timeStamp, sy]]
  },
  { passive: true },
)
addEventListener(
  'touchmove',
  e => {
    const t = e.touches[0],
      now = e.timeStamp
    if (!axis) {
      const dx = t.clientX - sx,
        dy = t.clientY - sy
      if (Math.hypot(dx, dy) < 8) return
      // sideways means something only at the row of computers, and just before it; anywhere else a thumb's crooked start is still a dive
      axis = (level === 'desert' ? p < 0.01 : p > 0.6) && Math.abs(dx) > Math.abs(dy) ? 'h' : 'v'
      ty = sy + clamp(dy, -8, 8)
      if (axis === 'h') {
        sx += clamp(dx, -8, 8)
        trail = [[trail[0][0], sx]]
        slide('start', 0)
      } // a busy phone can give a whole swipe as one step: it still counts
      else if (!locked && Math.abs((tw?.to ?? goal ?? p) - p) > MOTION.near) {
        tw = null
        goal = null
        vel = 0
        pending = 0
      }
    }
    if (axis === 'h') {
      trail = [...trail.filter(q => now - q[0] < 80), [now, t.clientX]]
      return slide('move', t.clientX - sx)
    }
    trail = [...trail.filter(q => now - q[0] < 80), [now, t.clientY]]
    const d = ((ty - t.clientY) * MOTION.travel) / MOTION.finger
    ty = t.clientY
    lastIn = performance.now()
    if (!sink) ahead += d
    else if (!spent) drag(d)
  },
  { passive: true },
)
const release = (e: TouchEvent) => {
  if (e.touches.length) return
  holding = false
  lastIn = -1e9 // settles on the next frame
  const now = e.timeStamp
  if (axis === 'v') {
    const q = trail.find(q => now - q[0] < 100),
      v = q && now - q[0] > 4 ? (q[1] - trail[trail.length - 1][1]) / (now - q[0]) : 0
    if (!sink) {
      if (ahead > 0 || v > MOTION.flick) early = 1
      ahead = 0
      return
    }
    if (spent || locked || goal != null || tw) return
    if (Math.abs(v) > MOTION.flick) thrown = v > 0 ? 1 : -1
    vel = clamp((v * 1000) / MOTION.finger, -MOTION.throw, MOTION.throw)
    return
  }
  if (axis !== 'h') return
  const q = trail.find(q => now - q[0] < 100),
    x = trail[trail.length - 1][1] // a finger that stopped first has no speed
  slide('end', x - sx, q && now - q[0] > 4 ? ((x - q[1]) / (now - q[0])) * 1000 : 0)
  axis = null
}
addEventListener('touchend', release, { passive: true })
addEventListener('touchcancel', release, { passive: true })

addEventListener('keydown', e => {
  if (locked || !sink || e.metaKey || e.ctrlKey || e.altKey) return
  if ((e.target as HTMLElement | null)?.closest?.('button, a, input, textarea, select')) return // a focused screen owns Space/Enter
  const k = e.key
  const n =
    k === 'ArrowDown' || k === 'PageDown' || k === ' '
      ? MOTION.keyStep
      : k === 'ArrowUp' || k === 'PageUp'
        ? -MOTION.keyStep
        : 0
  if (n) scroll.tween(clamp(p + n))
  else if (k === 'End') scroll.tween(1)
  else if (k === 'Home') scroll.tween(0)
  else return
  e.preventDefault()
})
