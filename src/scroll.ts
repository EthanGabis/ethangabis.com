// The one scroll. No native scrolling: wheel, touch, keys and clicks all feed a virtual progress 0..1 that exactly one
// level's sink is bound to at a time (the App re-binds on level changes). Input never writes p directly — it accumulates
// into a single rAF step, so a 120 Hz trackpad and a 40 Hz mouse notch cover the same distance per pixel, and the motion
// carries velocity: a flick glides out under friction, the ends absorb what is left of it, and a stop within reach pulls p
// onto it once the hand lets go. Pushing past either end calls the edge hook instead of moving — that is how levels hand
// over, and the velocity crosses the seam with it so a continuous flick never stops dead.
import { REDUCED } from './reduced'

export type Level = 'meadow' | 'desert'

// Every number the feel depends on, in one place.
export const MOTION = {
  travel: 1200,      // px of wheel/touch travel for a full dive (p 0 → 1) — identical on every level (≈ 2 trackpad swipes)
  mouseStep: 0.9,    // a mouse notch is coarse: scale it so both devices cover `travel` at the same speed (≈ 13 notches)
  mouseSmooth: 0.075,// s — and drain the notch over a few frames, so it glides instead of stepping
  k: 20,             // the follow: p → target by 1 − exp(−k·dt), frame-rate independent (the engine adds its own 75 ms)
  friction: 4.2,     // 1/s — momentum decay once input stops (a flick glides ≈ 700 ms)
  cap: 0.045,        // progress per frame, max: a flick can never cross a level boundary inside one step (the rest waits its turn)
  dtMax: 0.05,       // s — a dropped frame must not teleport p
  quiet: 120,        // ms of no input before an endpoint magnet may fire
  reach: 0.08,       // how near a stop the magnet reaches
  magnetMs: 450,
  rubber: 0.92,      // within 1 − rubber of an end, input is absorbed: ease in, never a wall
  rubberDepth: 0.8,  // ...but not all of it, or the end — and the level handoff behind it — would cost unbounded travel
  click: [900, 1600] as [number, number], // a click tween's duration, by distance
  keyStep: 0.25,     // ↓/↑/Space/PageDn
  idle: 60,          // ms — a trackpad's own momentum phase is input; coast only once that has stopped too
}

const clamp = (v: number) => Math.min(Math.max(v, 0), 1)
const smoothstep = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
const outCubic = (t: number) => 1 - (1 - t) ** 3
const inOutQuint = (t: number) => t < 0.5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2
const cap = (d: number) => Math.max(-MOTION.cap, Math.min(MOTION.cap, d))
// input dies out as p nears the end it is heading for
const absorb = (d: number, at: number) => d * (1 - MOTION.rubberDepth * smoothstep(MOTION.rubber, 1, d > 0 ? at : 1 - at))

type Tween = { from: number; to: number; t0: number; ms: number; ease: (t: number) => number; v: number }
let p = 0, target = 0, vel = 0                 // shown, where input wants it, progress per second
let level: Level | null = null, locked = false, stops = [0, 1]
let sink: ((p: number) => void) | null = null, edge: ((dir: -1 | 1) => void) | null = null
let pending = 0, smoothing = 0, lastIn = -1e9  // px waiting to be applied, its drain constant, when input last arrived
let tw: Tween | null = null, raf = 0, last = 0

const wake = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(step) } }

function step(now: number) {
  raf = 0
  const dt = Math.min((now - last) / 1000, MOTION.dtMax) || 1 / 60; last = now
  const was = p

  if (tw) {                                    // a click or magnet tween owns p until it lands or input takes it
    const t = Math.min((now - tw.t0) / tw.ms, 1)
    p = target = clamp(tw.from + (tw.to - tw.from) * tw.ease(t))   // target rides along: an interrupt must not yank p back
    tw.v = (p - was) / dt                      // kept so an interrupt inherits the speed instead of stopping dead
    if (t >= 1) { vel = 0; tw = null }
  } else if (pending) {                        // input: one application per frame, whatever arrived since the last one
    const take = smoothing ? pending * (1 - Math.exp(-dt / smoothing)) : pending
    pending = Math.abs(pending - take) < 0.5 ? 0 : pending - take
    const raw = take / MOTION.travel, ab = absorb(raw, target), d = cap(ab)
    pending += (ab - d) * MOTION.travel        // what the per-frame cap held back is not thrown away: a hard flick keeps its distance
    if (Math.abs(pending) > MOTION.travel * 0.6) pending = Math.sign(pending) * MOTION.travel * 0.6   // ...but a wild flick still can't queue a dive-and-a-half
    // velocity is the hand's speed, not the absorbed one: the rubber band shapes the approach, the flick still carries
    if (!REDUCED) vel = vel * 0.5 + (cap(raw) / dt) * 0.5
    if ((d < 0 && target <= 0) || (d > 0 && target >= 1)) { pending = 0; edge?.(d < 0 ? -1 : 1) }
    else target = clamp(target + d)
    lastIn = now
    if (REDUCED) p = target
  } else if (!REDUCED) {
    if (vel && now - lastIn > MOTION.idle) {    // coast
      target = clamp(target + cap(absorb(vel * dt, target)))
      vel *= Math.exp(-MOTION.friction * dt)   // kept alive at an end: it is what crosses the handoff seam
      if (Math.abs(vel) < 0.02) vel = 0
    }
    if (!vel && now - lastIn > MOTION.quiet) {  // endpoint magnet: only once the hand is off
      const s = stops.find(s => Math.abs(target - s) <= MOTION.reach && Math.abs(target - s) > 1e-4)
      if (s != null) tw = { from: p, to: s, t0: now, ms: MOTION.magnetMs, ease: outCubic, v: 0 }
    }
  }

  if (!tw) {
    p += (target - p) * (REDUCED ? 1 : 1 - Math.exp(-MOTION.k * dt))
    if (Math.abs(target - p) < 1e-4) p = target
  }
  if (p !== was) sink?.(p)
  if (tw || vel || pending || p !== target || now - lastIn < MOTION.quiet + 50) raf = requestAnimationFrame(step)
}

export const scroll = {
  get p() { return p },
  get level() { return level },
  get velocity() { return tw ? tw.v : vel },
  // Re-binding the same level keeps its position. A click tween must not survive a handoff (it would drive the level it
  // just handed over to); scroll momentum must — that seam is the one the user is flicking through.
  bind(l: Level, at: number, onP: (p: number) => void, onEdge: (dir: -1 | 1) => void, at_stops = [0, 1]) {
    if (tw) { tw = null; vel = 0 }
    if (level !== l) p = target = at
    level = l; stops = at_stops; sink = onP; edge = onEdge; pending = 0; onP(p); wake()
  },
  to(v: number) { tw = null; vel = pending = 0; p = target = clamp(v); sink?.(p); wake() },
  lock(on: boolean) { locked = on; if (on) { tw = null; vel = pending = 0 } },   // inside a site the iframe owns the wheel
  nudge(px: number, mouse = false) {
    if (locked || !sink) return
    if (tw) { vel = tw.v; tw = null }           // scroll always wins, at the speed the tween had reached
    pending += px
    smoothing = REDUCED || !mouse ? 0 : MOTION.mouseSmooth
    lastIn = performance.now()
    wake()
  },
  // a click-driven dive: ease p to v, easeInOutQuint, longer the further it goes. Any input takes over at once.
  tween(v: number, ms?: number) {
    const to = clamp(v), d = Math.abs(to - p)
    pending = 0; vel = 0
    if (REDUCED) { tw = null; p = target = to; sink?.(p); return }
    tw = { from: p, to, t0: performance.now(), ms: ms ?? MOTION.click[0] + (MOTION.click[1] - MOTION.click[0]) * d, ease: inOutQuint, v: 0 }
    wake()
  },
}

const unit = (e: WheelEvent) => e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1
// a mouse notch is coarse and sparse; a trackpad sends many small (often fractional) deltas at ≥ 60 Hz
let mouse = false, tPrev = 0
addEventListener('wheel', e => {
  if (e.ctrlKey) return
  e.preventDefault()
  const now = performance.now()   // not e.timeStamp: same clock, and it keeps the classifier drivable from a test
  const px = e.deltaY * unit(e), dy = Math.abs(px), gap = now - tPrev; tPrev = now
  if (e.deltaMode !== 0 || (dy >= 40 && gap >= 40)) mouse = true
  else if (dy < 20 || gap < 20) mouse = false
  scroll.nudge(mouse ? px * MOTION.mouseStep : px, mouse)
}, { passive: false })

// touch: a drag, then its own velocity (last ~80 ms) through the same physics. The axis is locked by the first 8 px: a
// vertical drag is the dive, a horizontal one never touches p and ends as a `swipe` event (detail ±1, the finger's
// direction) if it was decisive — dx > 40 px and twice dy — for the desert's carousel. A tap is neither; it arrives as a click.
let ty = 0, tt = 0, tv = 0, sx = 0, sy = 0, axis: 'h' | 'v' | null = null
addEventListener('touchstart', e => { const t = e.touches[0]; sx = t.clientX; sy = ty = t.clientY; axis = null; tt = performance.now(); tv = 0; scroll.nudge(0) }, { passive: true })
addEventListener('touchmove', e => {
  const t = e.touches[0]
  if (!axis) { const dx = t.clientX - sx, dy = t.clientY - sy; if (Math.hypot(dx, dy) < 8) return; axis = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v'; ty = t.clientY }
  if (axis === 'h') return
  const now = performance.now(), y = t.clientY, d = (ty - y) * 2, ms = Math.max(now - tt, 1)
  tv = tv * 0.4 + (d / ms) * 0.6; ty = y; tt = now
  scroll.nudge(d)
}, { passive: true })
addEventListener('touchend', e => {
  if (axis === 'h') { const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy; if (Math.abs(dx) > 40 && Math.abs(dx) > 2 * Math.abs(dy)) dispatchEvent(new CustomEvent('swipe', { detail: Math.sign(dx) })); return }
  scroll.nudge(0); if (!REDUCED && Math.abs(tv) > 0.05) fling(tv * 1000 / MOTION.travel)
}, { passive: true })
const fling = (v: number) => { vel = v; lastIn = performance.now() - MOTION.idle - 1; wake() }

addEventListener('keydown', e => {
  if (locked || !sink || e.metaKey || e.ctrlKey || e.altKey) return
  if ((e.target as HTMLElement | null)?.closest?.('button, a, input, textarea, select')) return  // a focused screen owns Space/Enter
  const k = e.key
  const n = k === 'ArrowDown' || k === 'PageDown' || k === ' ' ? MOTION.keyStep : k === 'ArrowUp' || k === 'PageUp' ? -MOTION.keyStep : 0
  if (n) scroll.tween(clamp(p + n))
  else if (k === 'End') scroll.tween(1)
  else if (k === 'Home') scroll.tween(0)
  else return
  e.preventDefault()
})
