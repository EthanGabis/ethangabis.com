import { useEffect, useRef } from 'react'
import { smooth } from '../dive/math'
import type { Dive } from '../dive/useDive'
import { MOBILE } from '../mobile'
import { REDUCED } from '../reduced'

// Smoke from the chimney of the little house. A puff is stored relative to the chimney, in units of the painting's width, so
// the plume moves, zooms and straightens with the painting. The cursor disturbs it: puffs near it are pushed away, carried
// along and swirled, and then the plume settles again.
const CHIMNEY = [0.8086, 0.5352] // its mouth, in fractions of the painting
const HOUSE = 0.55 // the zoom exponent of the plane that the house stands on (MEADOW.layers)

const MOST = MOBILE ? 40 : 64 // puffs
const RATE = MOBILE ? 8 : 12 // puffs per second
const LIFE = 5 // s
const RISE = 0.017 // per second
const RADIUS = 0.0022 // at birth
const GROWTH = 0.0042 // of the radius, per second
const DRAG = 2.6 // 1/s: how fast a disturbed puff settles
const REACH = 0.045 // how near the cursor must be
const PUSH = 0.22
const SWIRL = 0.09
const CARRY = 0.6 // the share of the cursor's own speed that the smoke takes
const RESOLUTION = 0.6 // it is nothing but soft gradients, so fewer pixels are enough

interface Puff {
  x: number
  y: number
  vx: number
  vy: number
  age: number
  life: number
  seed: number
  radius: number
}
interface Cursor {
  x: number
  y: number
  vx: number
  vy: number
  at: number
}

const newPuff = (): Puff => ({
  x: (Math.random() - 0.5) * 0.004,
  y: 0,
  vx: 0,
  vy: 0,
  age: 0,
  life: LIFE * (0.75 + Math.random() * 0.5),
  seed: Math.random() * 100,
  radius: RADIUS * (0.7 + Math.random() * 0.8),
})

function disturb(puff: Puff, cursor: Cursor, dt: number) {
  const dx = puff.x - cursor.x,
    dy = puff.y - cursor.y,
    distance = Math.hypot(dx, dy)
  if (distance >= REACH) return
  const force = (1 - distance / REACH) ** 2 * dt,
    nx = dx / (distance || 1e-4),
    ny = dy / (distance || 1e-4),
    swirl = SWIRL * (Math.sign(cursor.vx * ny - cursor.vy * nx) || 1)
  puff.vx += (nx * PUSH - ny * swirl + cursor.vx * CARRY) * force
  puff.vy += (ny * PUSH + nx * swirl + cursor.vy * CARRY) * force
}

function move(puff: Puff, cursor: Cursor | null, now: number, dt: number) {
  const k = puff.age / puff.life
  // it rises slower as it cools, and wanders more
  const wander = Math.sin(now * 0.6 + puff.seed) * 0.006 + Math.sin(now * 1.9 + puff.seed * 2.3) * 0.003
  puff.y -= RISE * (1 - 0.45 * k) * dt
  puff.x += wander * (0.3 + k) * dt
  if (cursor) disturb(puff, cursor, dt)
  puff.x += puff.vx * dt
  puff.y += puff.vy * dt
  const damping = Math.exp(-DRAG * dt)
  puff.vx *= damping
  puff.vy *= damping
}

function draw(x: CanvasRenderingContext2D, cx: number, cy: number, radius: number, alpha: number) {
  const { clientWidth, clientHeight } = x.canvas
  const outside = cx < -radius || cy < -radius || cx > clientWidth + radius || cy > clientHeight + radius
  if (alpha <= 0.004 || radius <= 0.4 || outside) return
  const gradient = x.createRadialGradient(cx, cy, 0, cx, cy, radius)
  gradient.addColorStop(0, `rgba(255,255,255,${alpha})`)
  gradient.addColorStop(0.45, `rgba(250,251,255,${alpha * 0.55})`)
  gradient.addColorStop(1, 'rgba(240,246,255,0)')
  x.fillStyle = gradient
  x.beginPath()
  x.arc(cx, cy, radius, 0, 2 * Math.PI)
  x.fill()
}

export function ChimneySmoke({ dive: { onFrame, project } }: { dive: Dive }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const pointer = useRef<[number, number] | null>(null) // px

  useEffect(() => {
    if (REDUCED || MOBILE) return
    const onMove = (ev: PointerEvent) => {
      pointer.current = [ev.clientX, ev.clientY]
    }
    const onLeave = () => {
      pointer.current = null
    }
    const page = document.documentElement
    page.addEventListener('pointermove', onMove, { passive: true })
    page.addEventListener('pointerleave', onLeave)
    return () => {
      page.removeEventListener('pointermove', onMove)
      page.removeEventListener('pointerleave', onLeave)
    }
  }, [])

  useEffect(() => {
    if (REDUCED) return
    const canvas = ref.current!,
      x = canvas.getContext('2d')!
    let puffs: Puff[] = []
    let due = 0 // puffs, with fractions
    let last = 0
    let cursor: Cursor | null = null
    return onFrame(({ p }) => {
      const scale = Math.min(devicePixelRatio || 1, 2) * RESOLUTION
      const width = Math.round(canvas.clientWidth * scale),
        height = Math.round(canvas.clientHeight * scale)
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      x.setTransform(scale, 0, 0, scale, 0, 0)
      x.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight)
      const visible = 1 - smooth(0.02, 0.16, p) // it goes as soon as the dive starts
      if (visible <= 0.001) {
        puffs = []
        return
      }

      // the chimney on the screen, and the px of one unit on its plane
      const [cx, cy] = project(CHIMNEY[0], CHIMNEY[1], HOUSE),
        [rx, ry] = project(CHIMNEY[0] + 0.02, CHIMNEY[1], HOUSE),
        unit = Math.hypot(rx - cx, ry - cy) / 0.02
      if (!unit) return
      const now = performance.now() / 1000,
        dt = Math.min(last ? now - last : 0.016, 0.05)
      last = now

      if (pointer.current) {
        const px = (pointer.current[0] - cx) / unit,
          py = (pointer.current[1] - cy) / unit,
          passed: number = cursor ? Math.max(now - cursor.at, 1e-3) : 1
        const [vx, vy]: number[] = cursor ? [(px - cursor.x) / passed, (py - cursor.y) / passed] : [0, 0]
        cursor = { x: px, y: py, vx, vy, at: now }
      } else cursor = null

      due = Math.min(due + dt * RATE, 4)
      for (; due >= 1 && puffs.length < MOST; due--) puffs.push(newPuff())
      for (const puff of puffs) puff.age += dt
      puffs = puffs.filter(puff => puff.age < puff.life)
      for (const puff of puffs) {
        move(puff, cursor, now, dt)
        const alpha = visible * 0.17 * Math.min(1, puff.age / 0.4) * (1 - puff.age / puff.life) ** 1.5
        draw(x, cx + puff.x * unit, cy + puff.y * unit, (puff.radius + GROWTH * puff.age) * unit, alpha)
      }
    })
  }, [onFrame, project])

  if (REDUCED) return null
  return <canvas ref={ref} className="weather" aria-hidden />
}
