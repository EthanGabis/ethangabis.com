import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { BLEED } from '../bleed'
import { inBox, inQuad } from '../dive/hit'
import { centroid, clamp } from '../dive/math'
import type { Dive } from '../dive/useDive'
import { listen } from '../listen'
import { MOBILE } from '../mobile'
import { REDUCED } from '../reduced'
import { scroll, type Slide } from '../scroll'
import { SEATS, seat } from './field'
import { after, PAIR } from './row'
import type { Row } from './useRow'

const SIDE = 0.24 // where a stop fills the screen, a tap this near to either side goes to the next one
const FLICK = 120 // px/s: a finger faster than this goes on the way it moves, however short the drag
const DRAG = 0.12 // the share of the screen's width after which a slow drag goes on too
const PRESS = 60 // ms of brighter light after a press
const SOFT = 0.55 // how hard the row pulls back past its ends

const onControl = (target: EventTarget | null, controls = 'button, a') =>
  target instanceof Element && !!target.closest(controls)

interface Options {
  dive: Dive
  row: Row
  active: boolean
  lit: boolean // the zoom into the desert is nearly done
  arrived: boolean // a page is open
  enter: (id: string | null, inside: boolean) => void
}

// The pointer, the finger and the arrow keys in the desert. A click dives in and a swipe moves the row.
export function useDesertInput({ dive, row, active, lit, arrived, enter }: Options) {
  const { engine } = dive
  const [hover, setHover] = useState<string | null>(null)
  const press = useRef<{ id: string | null; until: number }>({ id: null, until: 0 })

  // the computer at a point of the viewport, or else the nearest one
  const hit = (clientX: number, clientY: number) => {
    const e = engine.current!
    // the scene is centred, and can be laid out larger than the screen
    const x = clientX + (e.size[0] - innerWidth) / 2,
      y = clientY + BLEED.top + (e.size[1] - innerHeight - BLEED.top - BLEED.bottom) / 2
    let best = { id: row.targetNow.current, inside: false },
      least = Infinity
    for (const { id } of SEATS) {
      const quad = e.projectQuad(id)
      if (inQuad(quad, x, y, 6)) return { id, inside: true }
      const [cx, cy] = centroid(quad),
        distance = Math.hypot(cx - x, cy - y)
      if (distance >= least) continue
      least = distance
      best = { id, inside: false }
    }
    return best
  }

  const lightAt = (x: number, y: number) => {
    if (MOBILE || !engine.current || !row.isAtRest()) return
    const { id, inside } = hit(x, y)
    setHover(inside ? id : null)
    if (inside && id !== row.targetNow.current) row.select(id)
  }
  const onMove = useEffectEvent((ev: PointerEvent) => lightAt(ev.clientX, ev.clientY))
  // the cursor can stand on a computer when the desert opens, and has not moved since
  const pointer = useRef<[number, number] | null>(null)
  useEffect(
    () =>
      listen({
        pointermove: ev => {
          pointer.current = [ev.clientX, ev.clientY]
        },
      }),
    [],
  )
  const onArrive = useEffectEvent(() => {
    if (pointer.current) lightAt(...pointer.current)
  })
  // A scroll from rest goes into the computer under the cursor, or else the nearest one. The event has the place itself. It
  // comes here after src/scroll.ts has started the movement, and before the first frame of it.
  const onWheel = useEffectEvent((ev: WheelEvent) => {
    if (MOBILE || !engine.current || !scroll.moving || scroll.p > 0) return
    const { id } = hit(ev.clientX, ev.clientY)
    if (id !== row.targetNow.current) row.select(id)
  })
  const onDown = useEffectEvent((ev: PointerEvent) => {
    if (!engine.current || onControl(ev.target, 'button:not(.hit), a')) return
    const { id, inside } = hit(ev.clientX, ev.clientY)
    // two computers in the middle: a finger that starts a dive near one of them means that one
    const choosing = MOBILE && row.at.current === PAIR && engine.current.progress < 0.001
    if (choosing && seat(id).stop === 0) row.aim(id)
    press.current = { id: inside ? id : null, until: performance.now() + PRESS }
  })

  // At rest a click goes to the computer under it. On a cover it goes on into the page, or back when it is beside the cover;
  // a phone's cover fills the screen and has a Back button, so there every tap goes in.
  const clickAt = (x: number, y: number) => {
    if (!engine.current) return
    const now = row.targetNow.current
    if (!row.isAtRest()) return enter(null, MOBILE || inBox(document.querySelector(`.cover.${now}`), x, y))
    const { id, inside } = hit(x, y)
    const wide = row.isWide()
    if (inside && (wide || row.at.current === PAIR || id === now)) enter(id, false)
    else if (inside)
      row.select(id) // the other one of a pair comes to the middle first
    else if (wide) return
    else if (x < SIDE * innerWidth) row.step(-1)
    else if (x > (1 - SIDE) * innerWidth) row.step(1)
  }
  const onClick = useEffectEvent((ev: MouseEvent) => {
    // detail 0: a button that the keyboard pressed, which has its own handler
    if (ev.detail && !onControl(ev.target)) clickAt(ev.clientX, ev.clientY)
  })

  // The row is in the hand: one to one with the finger, softer past either end. When the finger lets go, the row goes on at
  // its speed to the next place. One gesture is one place.
  const grab = useRef<{ pan: number; at: number; dx: number } | null>(null)
  const sliding = useRef(false)
  const onSlide = useEffectEvent(({ detail: { phase, dx, v } }: CustomEvent<Slide>) => {
    const e = engine.current
    if (!e) return
    const list = row.places()
    if (phase === 'start' || !sliding.current) {
      const canMove = list.length > 1 && row.isAtRest() && !arrived
      grab.current = canMove ? { pan: e.panNow, at: row.at.current, dx } : null
    }
    sliding.current = phase !== 'end'
    if (!grab.current) return
    const { pan, at } = grab.current,
      moved = dx - grab.current.dx,
      width = e.coverWidth,
      to = pan - moved / width,
      low = list[0].pan,
      high = list[list.length - 1].pan
    if (phase !== 'end') {
      const room = innerWidth / width
      const soften = (past: number) => (past * room * SOFT) / (room + SOFT * past)
      const softened = to < low ? low - soften(low - to) : to > high ? high + soften(to - high) : to
      return e.setPan(REDUCED ? pan : softened)
    }
    grab.current = null
    const way = -Math.sign(moved)
    const goesOn = Math.abs(v) > FLICK ? -Math.sign(v) === way : Math.abs(moved) > innerWidth * DRAG
    row.moveTo(after(at, goesOn ? way : 0), to < low || to > high ? 0 : clamp(-v / width, -4, 4))
  })
  const onKey = useEffectEvent((ev: KeyboardEvent) => {
    if (ev.key === 'ArrowLeft') row.step(-1)
    else if (ev.key === 'ArrowRight') row.step(1)
  })

  // A tap or a swipe in the last moment of the zoom already means the desert: the zoom hurries, and it is done on arrival.
  const early = useRef<{ tap: [number, number] } | { step: number } | null>(null)
  useEffect(() => {
    if (active || !lit) return
    early.current = null
    return listen({
      click: ev => {
        if (!ev.detail || onControl(ev.target)) return
        early.current = { tap: [ev.clientX, ev.clientY] }
        scroll.hurry()
      },
      slide: ({ detail: { phase, dx } }) => {
        if (phase === 'start') scroll.hurry()
        if (phase === 'end') early.current = { step: -Math.sign(dx) }
      },
    })
  }, [active, lit])
  const replay = useEffectEvent((what: NonNullable<typeof early.current>) => {
    if ('step' in what) return row.step(what.step)
    const control = document.elementFromPoint(...what.tap)?.closest<HTMLElement>('button, a')
    if (control) control.click()
    else clickAt(...what.tap)
  })

  useEffect(() => {
    if (!active) return
    const what = early.current
    early.current = null
    const timer = setTimeout(() => (what ? replay(what) : onArrive()), 50) // after the scene has taken its new size
    const stop = listen({
      keydown: ev => onKey(ev),
      pointermove: ev => onMove(ev),
      pointerdown: ev => onDown(ev),
      wheel: ev => onWheel(ev),
      click: ev => onClick(ev),
      slide: ev => onSlide(ev),
    })
    return () => {
      clearTimeout(timer)
      stop()
      setHover(null)
    }
  }, [active])

  return { hover, setHover, press }
}
