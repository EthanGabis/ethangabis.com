// The one scroll. No native scrolling: wheel, touch, keys and clicks all move a virtual progress 0..1 that exactly one
// level's sink is bound to at a time (the App re-binds on level changes). Under a finger p follows one to one, with no
// smoothing, and glides on to the next stop when the finger lets go. A wheel, a key and a click start that glide at once.
// One gesture is one step: it never passes a stop, and the momentum a trackpad still sends is ignored. Pushing past either
// end calls the edge hook.
import { springStep } from './dive/math'
import { REDUCED } from './reduced'

export type Level = 'meadow' | 'desert'

// Every number the feel depends on, in one place.
export const MOTION = {
  travel: 1300, // px of wheel travel that count as a full dive (p 0 → 1), for the speed of the hand
  finger: 480, // px of finger travel for a full dive: a thumb's reach, two thirds of a phone's height
  flick: 0.25, // px per ms: a finger that leaves faster than this goes on in its direction, however short its way was
  throw: 1.8, // progress per second, max, that a finger can give the glide
  spring: 3.8, // 1/s — the critically damped glide onto a stop (a full dive ≈ 2 s), starting at the hand's speed
  land: [0.4, 4.5], // in the last 40% of the way the spring grows this much stiffer: the same speed, without the long slow end
  hurry: 14, // 1/s — the end of a glide when someone already taps on what is coming
  vmax: 1.3, // progress per second, max
  commit: 0.1, // the share of the way to the next stop after which letting go goes on; before it, it goes back
  tick: 3.9, // px: one wheel event this large is meant (the slowest notch of a mouse is 4)
  touch: 12, // px that smaller events add up to before they are; less is a hand that only rests on the trackpad
  gap: 200, // ms without a wheel event: the next one starts a new gesture
  spin: 900, // ms a stop holds against a wheel that never pauses
  near: 0.06, // this close to its stop, a glide lets a new gesture carry on past it
  dtMax: 0.05, // s — a dropped frame must not teleport p
  kick: 0.8, // progress per second a glide starts with (less for a short way): it answers at once
}

const clamp = (v: number, a = 0, b = 1) => Math.min(Math.max(v, a), b)
const landing = (left: number) => {
  const t = clamp(1 - left / MOTION.land[0])
  return MOTION.spring + MOTION.land[1] * t * t * (3 - 2 * t)
}

type Dir = -1 | 1
let p = 0 // progress
let vel = 0 // progress per second
let goal: number | null = null // the stop that p glides to, when no hand moves it

// the level that has the scroll
let level: Level | null = null
let locked = false
let stops = [0, 1]
let sink: ((p: number) => void) | null = null
let edge: ((dir: Dir) => void) | null = null

// the hand
let pending = 0 // px since the last frame
let dir: Dir = 1
let lastIn = -1e9
let holding = false // a finger is on the glass
let thrown: Dir | 0 = 0 // the finger left with a flick, this way
let spent = false // this gesture has done its step: the rest of it (a trackpad's own momentum) is ignored
let spentAt = 0
let hurried = false // the glide is asked to hurry

// what happens before a level can take it is kept until one can
let ahead = 0 // px that a finger moved before there was a scene
let catching = false // p is on its way to that finger
let early = 0 // progress asked for before there was a scene
let carry: Dir | 0 = 0 // a step past the end of a level, for the next one
let carryAt = 0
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
  if (goal != null) {
    // the exact solution of the spring for this frame, so the frame rate hardly changes it
    const x = p - goal,
      stiffness = hurried ? MOTION.hurry : landing(Math.abs(x))
    const [left, speed] = springStep(x, vel, stiffness, dt)
    p = clamp(goal + left)
    vel = speed
    if (Math.abs(p - goal) < 8e-4 || x > 0 !== p > goal) {
      p = goal
      goal = null
      vel = 0
      if (now - lastIn < MOTION.gap) spend() // a wheel that still turns stops here too
    }
  } else if (pending) {
    // the finger holds the picture: one to one, up to the next stop
    const d = clamp(pending / MOTION.travel, -1, 1) * (catching ? Math.min(1, 14 * dt) : 1),
      stop = next(p, dir)
    pending -= d * MOTION.travel
    if (catching) catching = Math.abs(pending) > 4
    else if (Math.abs(pending) < 0.01) pending = 0
    if (stop == null) {
      // already at the end: the level around or inside this one takes over
      pending = 0
      edge?.(dir)
    } else {
      p = dir > 0 ? Math.min(p + d, stop) : Math.max(p + d, stop)
      if (holding) vel = clamp(vel * 0.6 + ((p - was) / dt) * 0.4, -MOTION.vmax, MOTION.vmax)
      if (p === stop) {
        vel = 0
        spend()
      }
    }
  } else if (!holding) settle()
  if (goal == null) hurried = false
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
  bind(l: Level, at: number, onP: (p: number) => void, onEdge: (dir: Dir) => void, stopsAt = [0, 1]) {
    if (level !== l) {
      p = at
      goal = null
      vel = 0
      pending = 0
    }
    level = l
    stops = stopsAt
    sink = onP
    edge = onEdge
    onP(p)
    if (holding && ahead > 0) {
      // the finger is still down: the picture comes to it
      pending = ahead
      dir = 1
      catching = true
      early = 0
    }
    ahead = 0
    if (early) {
      const to = early
      early = 0
      this.tween(to)
    }
    if (carry && performance.now() - carryAt < 300) {
      const d = carry
      carry = 0
      if (next(p, d) != null) go(d)
    }
  },
  // on an open project the page has the wheel
  lock(on: boolean) {
    locked = on
    if (on) {
      goal = null
      vel = pending = 0
    }
  },
  // A page that opened under the wheel: is this event still the push that opened it?
  isOldPush(e: WheelEvent) {
    if (e.deltaY) feel(e)
    return spent
  },
  // the last part of a movement, quickly: someone already reaches for what is there
  hurry() {
    if (goal != null && Math.abs(goal - p) <= 0.25) hurried = true
  },
  // A click's dive: the same glide as a swipe's. Input the other way takes over at once.
  tween(v: number) {
    const to = clamp(v)
    if (!sink) {
      early = to
      return
    }
    if (goal === to) return this.hurry() // already on the way: a second tap must not start it again
    pending = 0
    if (REDUCED) {
      goal = null
      vel = 0
      p = to
      sink(p)
      return
    }
    const way = Math.sign(to - p),
      speed = Math.sign(vel) === way ? Math.abs(vel) : 0
    goal = to
    vel = way * Math.max(speed, MOTION.kick * Math.min(1, Math.abs(to - p) * 2))
  },
}

// the finger moved by px. While p already travels that way the finger has nothing to add; the other way, it takes over.
function drag(px: number) {
  if (locked || !sink || !px) return
  const d: Dir = px > 0 ? 1 : -1
  if (goal != null) {
    if (Math.sign(goal - p) === d) {
      if (Math.abs(goal - p) > MOTION.near) return spend()
      p = goal
      sink(p)
    }
    goal = null
    vel = 0
  }
  if (d !== dir) pending = 0
  dir = d
  pending += px
}

// A mouse sends a few large events and a trackpad many small ones, which go on by themselves after the fingers leave. A
// smooth wheel is something in between, so nothing here asks which one it is. All of them mean a direction, and the first
// clear event starts the step.
const unit = (e: WheelEvent) => (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1)
let way: Dir = 1
let push = 0 // px in this gesture
let peak = 0 // its largest event
let low = 0 // the smallest one since then: momentum only ever shrinks
let calm = 0 // the same for px per 8 ms: after a late frame the browser gives many events as one large one
let madeAt = 0 // when the hand made it, which is not when it arrived
let rises = 0 // events in a row that are larger than momentum could be

// A sideways wheel moves the row of computers: one gesture is one step, as everywhere. It goes out as the finger's `slide` does.
let row = 0 // px
let rowAt = -1e9
let sideways = false
let rowDone = false
let rowEnd: ReturnType<typeof setTimeout> | undefined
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
  clearTimeout(rowEnd)
  const end = (v: number) => {
    rowDone = true
    slide('end', row, v)
  }
  if (Math.abs(row) > 90) end(Math.sign(row) * 700)
  else {
    slide('move', row)
    rowEnd = setTimeout(end, 90, 0)
  }
  return true
}
// Feels one wheel event: is it a new push, or still the last one? Returns how fast the hand is, in progress per second.
function feel(e: WheelEvent) {
  const now = performance.now(),
    gap = now - lastIn,
    px = e.deltaY * unit(e),
    dy = Math.abs(px),
    at = (e.view ?? window).performance.timeOrigin + e.timeStamp, // a page in a frame has its own clock
    pace = dy / clamp((at - madeAt) / 8, 1, MOTION.gap / 8),
    grew = (times: number, more: number) => dy > low * times + more && pace > calm * times + more,
    d: Dir = px > 0 ? 1 : -1
  lastIn = now
  madeAt = at
  rises = grew(1.5, 2) ? rises + 1 : 0
  const turned = d !== way && dy > 3,
    again = dy < peak && (rises > 1 || grew(2, 6)), // a new push on top of the old momentum
    turning = goal == null && dy > peak * 0.6 && now - spentAt > MOTION.spin
  if (gap > MOTION.gap || turned || (spent && (again || turning))) {
    spent = false
    push = peak = 0
    way = d
  }
  if (dy >= peak) {
    peak = low = dy
    calm = pace
  }
  low = Math.min(low, dy)
  calm = Math.min(calm, pace)
  push += px
  return dy / Math.max(gap, 8) / (MOTION.travel / 1000)
}
addEventListener(
  'wheel',
  e => {
    if (e.ctrlKey) return
    e.preventDefault()
    if (rowWheel(e)) return
    const px = e.deltaY * unit(e),
      dy = Math.abs(px)
    if (!dy) return
    const speed = feel(e),
      d: Dir = px > 0 ? 1 : -1
    if (!sink && px > 0) early = 1
    if (locked || !sink) return
    if (spent) {
      if (dy === peak && goal != null && Math.sign(goal - p) === d) faster(speed) // the same hand, still speeding up
      return
    }
    if (dy < MOTION.tick && Math.abs(push) < MOTION.touch) return
    go(d, speed)
    spend()
  },
  { passive: false },
)

// the glide takes the speed of the hand, as far as it can still land softly
function faster(speed: number) {
  if (goal == null) return
  const left = goal - p,
    most = Math.min(MOTION.vmax, landing(Math.abs(left)) * Math.abs(left))
  vel = Math.sign(left) * Math.max(Math.abs(vel), Math.min(speed, most))
}

// One step, at once. A second one on the way only makes it faster. At the end of a level the step belongs to the next
// level, which binds a moment later: `carry` keeps it until then.
function go(d: Dir, speed = 0) {
  if (goal != null && Math.sign(goal - p) === d) {
    if (Math.abs(goal - p) > MOTION.near) {
      faster(Math.max(speed, MOTION.vmax))
      return scroll.hurry()
    }
    p = goal
    sink?.(p)
  }
  dir = d
  pending = 0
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
    goal = null
    p = stop
    sink?.(p)
    return
  }
  if (Math.sign(vel) !== d) vel = 0
  goal = stop
  faster(Math.max(speed, MOTION.kick * Math.min(1, Math.abs(goal - p) * 2)))
}

// touch: a drag, then the glide at the finger's own speed. The axis is locked by the first 8 px: a vertical drag is the
// dive, a horizontal one never touches p. It goes out as `slide` events for the desert's carousel: dx since the lock, and at
// the end the finger's speed in px/s. A vertical finger on a moving picture catches it where it is. A tap is neither; it
// arrives as a click.
declare global {
  interface WindowEventMap {
    slide: CustomEvent<Slide>
  }
}
export type Slide = { phase: 'start' | 'move' | 'end'; dx: number; v: number }
const slide = (phase: Slide['phase'], dx: number, v = 0) =>
  dispatchEvent(new CustomEvent<Slide>('slide', { detail: { phase, dx, v } }))
let ty = 0
let sx = 0
let sy = 0
let axis: 'h' | 'v' | null = null
let trail: [number, number][] = [] // the finger's last 80 ms
addEventListener(
  'touchstart',
  e => {
    if (e.touches.length > 1) return
    const t = e.touches[0]
    sx = t.clientX
    sy = ty = t.clientY
    axis = null
    holding = true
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
        slide('start', 0) // a busy phone can give a whole swipe as one step: it still counts
      } else if (!locked && Math.abs((goal ?? p) - p) > MOTION.near) {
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
    if (spent || locked || goal != null) return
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
  const d =
    k === 'ArrowDown' || k === 'PageDown' || k === ' ' ? 1 : k === 'ArrowUp' || k === 'PageUp' ? -1 : 0
  if (d) {
    if (!e.repeat) go(d)
  } else if (k === 'End') scroll.tween(1)
  else if (k === 'Home') scroll.tween(0)
  else return
  e.preventDefault()
})
