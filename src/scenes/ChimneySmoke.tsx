import { useEffect, useRef } from 'react'
import { smooth } from '../dive/math'
import { MOBILE } from '../mobile'
import { REDUCED } from '../reduced'
import type { Dive } from '../dive/useDive'

// Smoke from the little house's chimney. The plume lives in the scene, not on the screen: every puff is stored in units of
// the image's width, relative to the chimney, and drawn at chimney + offset * scale each frame — so it parallaxes, zooms and
// straightens with the meadow for free, and needs no state of its own when the window resizes.
// The cursor is a real disturbance: puffs near it are pushed out of the way, dragged along with the pointer's motion and
// given a little swirl, then the plume settles back. Nothing here is interactive (pointer-events: none) — it is only weather.

const CHIMNEY = [0.8086, 0.5352] // the chimney's mouth, measured from layer-mid.webp (fractions of the 4K frame)
const MID_EXP = 0.55 // the plane the house sits on: its zoom exponent (see MEADOW.layers)

// Everything below is in image-widths, so it is tied to the painting, not the window. For scale: the chimney's mouth is
// ~0.003 wide and the whole house ~0.19, so a plume that rises 0.085 over its life reads as a small cottage's smoke.
const MAX = MOBILE ? 40 : 64
const RATE = MOBILE ? 8 : 12 // puffs per second
const LIFE = 5.0 // seconds
const RISE = 0.017 // image-widths per second, upward
const GROW = 0.0042 // radius growth per second
const R0 = 0.0022 // radius at birth
const DRAG = 2.6 // how fast a disturbed puff settles back (1/s)
const REACH = 0.045 // how close the cursor must come to disturb a puff (image-widths)
const PUSH = 0.22 // cursor shove, as an acceleration: terminal speed is PUSH/DRAG
const SWIRL = 0.09 // the sideways curl it leaves behind
const CARRY = 0.6 // how much of the pointer's own motion the smoke picks up

type Puff = {
  x: number
  y: number
  vx: number
  vy: number
  t: number
  life: number
  seed: number
  r0: number
}

export function ChimneySmoke({ dive }: { dive: Dive }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const puffs = useRef<Puff[]>([])
  const spawn = useRef(0)
  const last = useRef(0)
  // the pointer in local units, and its velocity — both null until the mouse has actually moved over the page
  const ptr = useRef<{ x: number; y: number; vx: number; vy: number; at: number } | null>(null)
  const ptrPx = useRef<[number, number] | null>(null)

  useEffect(() => {
    if (REDUCED || MOBILE) return
    const onMove = (e: PointerEvent) => {
      ptrPx.current = [e.clientX, e.clientY]
    }
    const onOut = () => {
      ptrPx.current = null
    }
    addEventListener('pointermove', onMove, { passive: true })
    addEventListener('pointerleave', onOut, { passive: true })
    return () => {
      removeEventListener('pointermove', onMove)
      removeEventListener('pointerleave', onOut)
    }
  }, [])

  useEffect(
    () =>
      dive.onFrame(({ p }) => {
        const cv = ref.current,
          e = dive.engine.current
        if (!cv || !e) return
        const dpr = Math.min(devicePixelRatio || 1, 2) * 0.6 // the plume is nothing but soft gradients: a full-retina layer to clear and composite every frame buys nothing
        const w = cv.clientWidth,
          h = cv.clientHeight
        if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
          cv.width = Math.round(w * dpr)
          cv.height = Math.round(h * dpr)
        }
        const g = cv.getContext('2d')!
        g.setTransform(dpr, 0, 0, dpr, 0, 0)
        g.clearRect(0, 0, w, h)

        // the plume is only weather on the meadow: it goes as soon as the dive starts, well before the monitor owns the frame
        const vis = 1 - smooth(0.02, 0.16, p)
        if (vis <= 0.001) {
          puffs.current.length = 0
          return
        }

        // the chimney on screen, and how many px one image-width unit is on the house's plane right now
        const [cx, cy] = dive.project(CHIMNEY[0], CHIMNEY[1], MID_EXP)
        const [ax, ay] = dive.project(CHIMNEY[0] + 0.02, CHIMNEY[1], MID_EXP)
        const S = Math.hypot(ax - cx, ay - cy) / 0.02
        if (!(S > 0)) return

        const now = performance.now() / 1000
        const dt = Math.min(last.current ? now - last.current : 0.016, 0.05) // a tab that was hidden must not teleport the plume
        last.current = now

        // the pointer, in the plume's own units
        if (ptrPx.current) {
          const lx = (ptrPx.current[0] - cx) / S,
            ly = (ptrPx.current[1] - cy) / S
          const prev = ptr.current
          const dtp = prev ? Math.max(now - prev.at, 1e-3) : 1
          ptr.current = {
            x: lx,
            y: ly,
            vx: prev ? (lx - prev.x) / dtp : 0,
            vy: prev ? (ly - prev.y) / dtp : 0,
            at: now,
          }
        } else ptr.current = null

        spawn.current += dt * RATE
        while (spawn.current >= 1 && puffs.current.length < MAX) {
          spawn.current -= 1
          puffs.current.push({
            x: (Math.random() - 0.5) * 0.004,
            y: 0,
            vx: 0,
            vy: 0,
            t: 0,
            life: LIFE * (0.75 + Math.random() * 0.5),
            seed: Math.random() * 100,
            r0: R0 * (0.7 + Math.random() * 0.8),
          })
        }
        if (spawn.current > 4) spawn.current = 4

        const q = ptr.current
        for (let i = puffs.current.length - 1; i >= 0; i--) {
          const s = puffs.current[i]
          s.t += dt
          if (s.t >= s.life) {
            puffs.current.splice(i, 1)
            continue
          }
          const k = s.t / s.life

          // rise, slowing as it cools, with a slow lateral wander that widens as the puff ages
          s.y -= RISE * (1 - 0.45 * k) * dt
          s.x +=
            (Math.sin(now * 0.6 + s.seed) * 0.006 + Math.sin(now * 1.9 + s.seed * 2.3) * 0.003) *
            (0.3 + k) *
            dt

          if (q) {
            // the cursor: push out of the way, drag along, and swirl a little
            const dx = s.x - q.x,
              dy = s.y - q.y
            const d = Math.hypot(dx, dy)
            if (d < REACH) {
              const f = (1 - d / REACH) ** 2,
                nx = dx / (d || 1e-4),
                ny = dy / (d || 1e-4)
              const sw = Math.sign(q.vx * ny - q.vy * nx) || 1
              s.vx += (nx * PUSH - ny * sw * SWIRL + q.vx * CARRY) * f * dt
              s.vy += (ny * PUSH + nx * sw * SWIRL + q.vy * CARRY) * f * dt
            }
          }
          const damp = Math.exp(-DRAG * dt)
          s.x += s.vx * dt
          s.y += s.vy * dt
          s.vx *= damp
          s.vy *= damp

          // draw: a soft round puff, fading in over its first breath and out over the rest
          const r = (s.r0 + GROW * s.t) * S
          const a = vis * 0.17 * Math.min(1, s.t / 0.4) * (1 - k) ** 1.5
          if (a <= 0.004 || r <= 0.4) continue
          const px = cx + s.x * S,
            py = cy + s.y * S
          if (px < -r || py < -r || px > w + r || py > h + r) continue
          const grd = g.createRadialGradient(px, py, 0, px, py, r)
          grd.addColorStop(0, `rgba(255,255,255,${a})`)
          grd.addColorStop(0.45, `rgba(250,251,255,${a * 0.55})`)
          grd.addColorStop(1, 'rgba(240,246,255,0)')
          g.fillStyle = grd
          g.beginPath()
          g.arc(px, py, r, 0, 6.2832)
          g.fill()
        }
      }),
    [dive.onFrame],
  ) // eslint-disable-line react-hooks/exhaustive-deps

  if (REDUCED) return null
  return <canvas ref={ref} className="weather" aria-hidden />
}
