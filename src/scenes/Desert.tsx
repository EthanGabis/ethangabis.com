import { Out } from '../Chrome'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { DiveConfig, FrameInfo } from '../dive/config'
import { smooth, warp } from '../dive/math'
import { DiveScene } from '../dive/DiveScene'
import { centroid, inBox, inQuad, place } from '../dive/hit'
import type { Dive } from '../dive/useDive'
import { BLEED } from '../bleed'
import { MOBILE, art } from '../mobile'
import { labelOf, defaultWorld, PROJECTS } from '../projects'
import { REDUCED } from '../reduced'
import { scroll, type Slide } from '../scroll'
import { AsciiField } from '../worlds/AsciiField'
import { ARRIVE, PASS, type Feed, type WorldFrame } from '../worlds/shared'
import {
  drift,
  FAR,
  firstOf,
  follow,
  GAP,
  HOME,
  NAMES,
  narrow,
  offset,
  ownName,
  seat,
  SEATS,
  STAMPS,
  type Seat,
} from './field'

// The desert: a row of vintage computers on the dunes at night, one stop for each project (src/projects.tsx, field.ts). The
// mechanic is the meadow's dive, with the house's covers on glass: a frosted pane mapped onto each screen, the site full-size
// behind it, translated with the glass (never scaled), the pane blurring away as you pass through. A phone and a desktop show the
// same scene; a wide window sees a few stops at once and a phone sees one.
const HORIZON = 0.463 // the ridge's highest row
const MOON = { cx: 0.4919, cy: 0.23186, r: 0.03183 }

// Three planes, back to front: sky (drawn 6% large — the edge margin), dunes, computers. The dunes are a floor: their
// exponent grows from the ridge to the computers' feet, so the ground under a machine moves with it while the far dunes recede. Every screen, cover and glow lives on the computers plane.
// pan: the crop slides from stop to stop; the far planes slide less, so it reads as depth. The sky goes on as its own reflection,
// so it slides so little that the reflected moon never comes up.
const SKY_PRE = 1.06,
  SKY_EXP = 0.22
const SKY_PAN = Math.min(0.6, 0.34 / Math.max(offset(PROJECTS.length - 1), 0.01))
const DUNES: [number, number, number, number] = [0.45, 1, 0.53, 0.7] // from the ridge to the back computers' feet
export const DESERT: DiveConfig = {
  layers: [
    // the sky is the plate 1:1, so under the pre-scale its texel c shows at 0.5 + (c − 0.5)·k: the moon's glow follows
    {
      url: art('desert/desert-plane-sky.webp'),
      mirror: true,
      exponent: SKY_EXP,
      preScale: SKY_PRE,
      amp: 0.1,
      stars: true,
      pan: SKY_PAN,
      moon: { cx: 0.5 + (MOON.cx - 0.5) * SKY_PRE, cy: 0.5 + (MOON.cy - 0.5) * SKY_PRE, r: MOON.r * SKY_PRE },
    },
    {
      url: art('desert/desert-plane-dunes.webp'),
      mirror: true,
      exponent: 0.6,
      amp: 0.5,
      pan: FAR,
      ground: DUNES,
    },
    { url: art('desert/desert-plane-computers.webp'), exponent: 1, amp: 1, stamps: STAMPS },
  ],
  backplate: art('desert/desert-empty.webp'),
  plateLayer: 2,
  wide: true,
  // every glass is square-on and fills the frame when the dive reaches its cover, so the cover reads as a page, not as a photo of one
  targets: SEATS.map(s => ({
    id: s.id,
    quad: s.quad,
    radius: s.radius,
    coverSize: s.size,
    layer: 2,
    straighten: { start: 0.4, end: PASS[0] - 0.02 },
  })),
  focusTargetId: HOME,
  straighten: { start: 0.4, end: PASS[0] - 0.02 },
  horizon: HORIZON,
  overscan: 1.08,
  dofMagnification: 1.0,
  parallax: 0.01,
  lift: 0.054, // room under the computers for the words
  marks: {
    fonts: ['700 40px "Instrument Sans"', '600 40px "JetBrains Mono"'],
    words: NAMES,
    stops: PROJECTS.length,
    gap: GAP,
    pan: FAR,
    follow,
  },
}

// The covers: one left-aligned grid for every computer (index.css .cover). At rest a title and a sentence; up close also the name, the
// paragraph and the way in. A computer brings its colours and its background, never a layout of its own.
// The machines wake together, with a slight ripple left to right, and switch off with the same ripple the other way.
// `backwards`/`forwards` fills hold each screen in its previous state until its turn.
const ripple = (stop: number) => Math.min(stop, 4) * 60 // ms: far shorter than the opening itself (340 ms), so it is one event with a ripple
const FAINT = 0.004 // not seen, but painted: the text is ready before the zoom needs it
const FULL = 0.999 // not 1: there Safari takes the layer apart and paints it again, in the middle of the zoom
const STILL_MS = 1200,
  RIPE_MS = 900
const WORDS = [PASS[0] + 0.01, PASS[0] + 0.08] as const // the cover's words fade here, the pane after them
const SELECT_BELOW = 0.03 // target switches only at rest: zoom is about the focus, so a switch mid-dive would jump
// clicking parks at PASS[0] — the cover full-frame, the pass-through not yet started; a second click finishes it
const parked = (p: number) => Math.abs(p - PASS[0]) < 0.02
const coverOf = (id: string) => document.querySelector(`.cover.${id}`)
const ZONE = 0.24 // where a stop fills the screen: a tap this near to either edge goes to the next one
// How far the words have gone from their layout at rest (0) to the one up close (1). One set of words that moves with the zoom, never two
// that change places: the title gets smaller, the sentence keeps its lines, and the name and the paragraph come into the room they leave.
const OPEN = [0.12, 0.66] as const
const FLICK = 120 // px/s: a finger faster than this goes the way it moves, however short the drag

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)

// A screen: a full-size world that never scales (it translates with the glass, so its center is behind the glass at rest and
// the site fills the screen at p=1; slightly dimmed at rest), the frosted pane mapped onto the whole glass, the cover's type
// box mapped onto it (the focus straightens it to its own aspect), fixed-pitch scanlines.
function Screen({
  s: {
    id,
    c,
    project,
    size: [w, h],
    stop,
  },
  dive,
  onFrame,
  arrived,
  powered,
  covered,
  chosen,
  diving,
  children,
}: {
  s: Seat
  dive: Dive
  onFrame: Feed
  arrived: boolean
  powered: boolean
  covered: boolean
  chosen: boolean
  diving: boolean
  children: ReactNode
}) {
  const world = useRef<HTMLDivElement>(null),
    pane = useRef<HTMLDivElement>(null),
    cov = useRef<HTMLDivElement>(null),
    scan = useRef<HTMLDivElement>(null)
  const crt = useRef<HTMLDivElement>(null)
  // dark → on → off → on …: the first state is dark with no animation (the machines start switched off), and every change
  // after that plays. `seen` is what tells a power-off apart from the initial darkness.
  // A world behind an opaque pane is not painted until it can matter: a moment after its machine is chosen, or when its dive starts.
  const open = !!c.live && !MOBILE,
    [ripe, setRipe] = useState(open)
  useEffect(() => {
    if (open) return
    if (!chosen) return setRipe(false)
    const t = setTimeout(() => setRipe(true), RIPE_MS)
    return () => clearTimeout(t)
  }, [open, chosen])
  const [phase, setPhase] = useState<'dark' | 'on' | 'off'>('dark')
  const seen = useRef(false)
  useEffect(() => {
    if (powered) {
      seen.current = true
      setPhase('on')
    } else setPhase(seen.current ? 'off' : 'dark')
  }, [powered])
  const near = useRef(-1)
  useEffect(
    () =>
      onFrame(({ p, at }) => {
        const e = dive.engine.current!
        const rest = 1 - smooth(0.5, 0.9, p),
          k = smooth(WORDS[1], PASS[1], p),
          kw = smooth(...WORDS, p) // the words go first, then the pane clears: two titles never show at once
        const ws = world.current!.style
        ws.transform = `translate(${at[0]}px, ${at[1]}px)`
        ws.filter = rest > 0.001 ? `brightness(${1 - 0.12 * rest})` : ''
        const ps = pane.current!.style
        ps.transform = e.getPaneMatrix(id)
        ps.filter = k > 0 ? `blur(${14 * k}px)` : ''
        ps.opacity = String(1 - k)
        if (id === 'mic') ps.setProperty('--k', String(kw))
        const cs = cov.current!.style
        cs.transform = `${e.getCoverMatrix(id)} translate(${w / 2}px, ${h / 2}px) scale(${1 + 0.25 * kw}) translate(${-w / 2}px, ${-h / 2}px)`
        cs.filter = ''
        cs.opacity = String(1 - kw)
        crt.current!.style.transform = e.getPaneMatrix(id) // the dark screen sits exactly on the glass, like the pane
        scan.current!.style.opacity = String((1 - k) * (1 - 0.75 * smooth(0.4, 0.8, p))) // a screen's lines from a distance, a readable page up close
        const z = smooth(...OPEN, p)
        if (z !== near.current) {
          near.current = z
          cs.setProperty('--z', z.toFixed(4))
        }
      }),
    [onFrame],
  ) // eslint-disable-line react-hooks/exhaustive-deps
  const [a, b] = project.colors,
    look = {
      width: w,
      height: h,
      '--W': `${w}px`,
      '--H': `${h}px`,
      '--a': a,
      '--b': b,
      '--on': `${ripple(stop)}ms`,
    } as CSSProperties
  return (
    <>
      <div
        ref={world}
        className={`hole-world ${id} ${!powered ? 'unlit' : ripe || (chosen && diving) ? '' : 'behind'}`}
        style={{ pointerEvents: arrived ? 'auto' : 'none' }}
        inert={!arrived}
      >
        <div className="world-vp">{children}</div>
      </div>
      <div ref={pane} className={`pane ${id}`} data-phase={phase} style={look}>
        <i />
      </div>
      {id === 'monitor' && <AsciiField onFrame={onFrame} on={powered && !covered} />}
      <div ref={cov} className={`cover ${id}`} data-phase={phase} style={look}>
        <div className="cv-sub">{labelOf(c)}</div>
        <div className="cv-mark">{c.logo ?? project.name}</div>
        <div className="cv-tag">{c.tag}</div>
        <p className="cv-text">{c.text}</p>
        <div className="cv-hint">
          {REDUCED ? 'click to enter' : MOBILE ? 'tap to enter' : 'scroll ↓ to enter'}
        </div>
      </div>
      {/* the machine's screen: dark until you are inside the desert, then it powers on — a hairline snaps open to full height,
        whites out and fades, leaving the cover behind it. Over the cover, so an off machine shows a screen, not a wordmark.
        Staggered per stop so they do not blink in unison. */}
      <div
        ref={crt}
        className={`crt ${phase}`}
        style={
          {
            width: w,
            height: h,
            '--on': `${ripple(stop)}ms`,
            '--off': `${ripple(PROJECTS.length - 1 - stop)}ms`,
          } as CSSProperties
        }
        aria-hidden
      >
        <i className="t" />
        <i className="b" />
        <span />
      </div>
      <div ref={scan} className="scan" />
    </>
  )
}

// where the row can stand: one place for each stop, but a window that is wide enough for several keeps them all in view and moves
// less, or not at all
const stopsOf = (vis: number) => {
  // vis: the part of the painting's width that the window shows
  const n = PROJECTS.length,
    last = offset(n - 1),
    room = (i: number) => Math.max(0, vis / 2 - (PROJECTS[i].computers.length > 1 ? 0.185 : 0.145)) // what stays free beside an end stop
  const lo = room(0),
    hi = last - room(n - 1)
  if (hi - lo < 0.1 && (lo > 0 || n === 1)) return [n === 1 ? 0 : (lo + hi) / 2]
  const all = PROJECTS.map((_, i) => clamp(offset(i), lo, hi))
  return all.filter((v, i) => i === 0 || (v - lo > 0.1 && v - all[i - 1] > 0.001)) // no step that hardly moves
}
// Where one stop fills the screen, every computer has a place of its own, also the two of a pair. A pair at the start is first seen
// whole, from between its two: that is place -1, and the first step from there goes to the one on that side.
type Spot = { pan: number; id: string | null }
const spotsOf = (vis: number): Spot[] =>
  narrow(vis) ? SEATS.map(s => ({ pan: s.x, id: s.id })) : stopsOf(vis).map(pan => ({ pan, id: null }))
const FIRST = PROJECTS[0].computers.length
const startOf = (vis: number) => (narrow(vis) && FIRST > 1 ? -1 : 0)
const panAt = (list: Spot[], i: number) => (i < 0 ? 0 : list[Math.min(i, list.length - 1)].pan)
const after = (i: number, d: number) => (i < 0 && d ? (d > 0 ? FIRST - 1 : 0) : i + d)
const nearest = (list: number[], v: number) =>
  list.reduce((b, x, i) => (Math.abs(x - v) < Math.abs(list[b] - v) ? i : b), 0)

export function Desert({
  dive,
  active,
  lit,
  around,
  mobile,
  onState,
}: {
  dive: Dive
  active: boolean
  lit: boolean
  around: Dive
  mobile: boolean
  onState: (s: { target: string; arrived: boolean }) => void
}) {
  const [target, setTargetState] = useState(HOME)
  const [hover, setHover] = useState<string | null>(null)
  // A project's page compiles its own shaders, which blocks a frame or more. So they load at quiet moments in which nothing moves, one
  // for each: the demo first (on a phone: once you are in the desert), then the heavier monitor. A phone waits with that one for its cover.
  const [calm, setCalm] = useState(0)
  useEffect(() => {
    if (calm > 1 || !dive.ready || (calm ? MOBILE || !active : MOBILE && !active)) return
    let at = scroll.p,
      since = performance.now()
    const t = setInterval(() => {
      if (scroll.p !== at) {
        at = scroll.p
        since = performance.now()
      } else if (performance.now() - since > STILL_MS) setCalm(calm + 1)
    }, 200)
    return () => clearInterval(t)
  }, [calm, active, dive.ready])
  const [arrived, setArrived] = useState(false) // p >= ARRIVE: the site owns the viewport and the pointer
  const [park, setPark] = useState(false) // at a cover every click navigates: in on it, back out off it
  const [row, setRow] = useState({ n: 1, at: 0 }) // the places of the row, and the one it is at (or on its way to)
  const press = useRef<{ id: string | null; till: number }>({ id: null, till: 0 }) // 60 ms of brighter glow on mousedown
  const text = useRef<HTMLDivElement>(null),
    car = useRef<HTMLDivElement>(null) // car: the row's controls (chevrons + dots)
  const ones = useRef<(HTMLDivElement | null)[]>([]) // the text under each stop
  const glows = useRef<Record<string, HTMLDivElement | null>>({})
  // hover light eases in/out instead of switching: per-screen 0..1, rising with a 220 ms time constant, falling with 420 ms
  const hoverAmt = useRef<Record<string, number>>(Object.fromEntries(SEATS.map(s => [s.id, 0])))
  const lastT = useRef(0)
  const boxes = useRef<Record<string, HTMLButtonElement | null>>({})
  const pointer = useRef([innerWidth / 2, innerHeight / 2])
  const st = useRef({ target, hover, arrived, park })
  st.current = { target, hover, arrived, park }
  // per-screen frame feeds: a world only ever sees its own dive — while another screen is the target it stays at rest (p=0)
  const subs = useRef<Record<string, Set<(f: WorldFrame) => void>>>(
    Object.fromEntries(SEATS.map(s => [s.id, new Set()])),
  )
  const feeds = useRef<Record<string, Feed>>(
    Object.fromEntries(
      SEATS.map(({ id }) => [
        id,
        (cb: (f: WorldFrame) => void) => {
          subs.current[id].add(cb)
          return () => {
            subs.current[id].delete(cb)
          }
        },
      ]),
    ),
  ).current

  // The row. It stands at one of `places`; `to` is where it is going. Steps come from the side zones, the chevrons and the arrow keys;
  // a finger holds the row itself (onSlide below), and a sideways wheel moves it by one.
  const goal = useRef(0),
    named = useRef(-1) // named: the stop whose name wears the style of one of its computers
  const vis = () => innerWidth / (dive.engine.current?.coverWidth ?? innerWidth)
  const places = () => spotsOf(vis())
  const wide = () => !narrow(vis()) // more than one stop in view
  const aim = (id: string) => {
    if (id !== st.current.target) {
      dive.setTarget(id)
      setTargetState(id)
      st.current.target = id
    }
  }
  const select = (id: string) => {
    // it is the one to dive into, and it is in view
    aim(id)
    const list = places(),
      k = list.findIndex(s => s.id === id),
      at = offset(seat(id).stop)
    if (k >= 0) {
      if (k !== goal.current && !(goal.current < 0 && k < FIRST)) moveTo(k)
    } else if (Math.abs(at - panAt(list, goal.current)) > vis() / 2 - 0.13)
      moveTo(
        nearest(
          list.map(s => s.pan),
          at,
        ),
      )
  }
  function moveTo(i: number, v0?: number) {
    const list = places(),
      k = clamp(i, i === startOf(vis()) ? i : 0, list.length - 1),
      pan = panAt(list, k)
    goal.current = k
    setRow({ n: list.length, at: k })
    dive.engine.current?.setPan(pan, true, v0)
    if (k >= 0 && list[k].id) aim(list[k].id!)
    else if (k >= 0 && Math.abs(offset(seat(st.current.target).stop) - pan) > vis() / 2 - 0.1)
      aim(
        firstOf(
          nearest(
            PROJECTS.map((_, i) => offset(i)),
            pan,
          ),
        ).id,
      ) // a computer that left the picture is no longer the one to dive into
  }
  const step = (d: number) => {
    if ((dive.engine.current?.progress ?? 0) < SELECT_BELOW) moveTo(after(goal.current, d))
  }
  // the places depend on the window: set again when it changes
  useEffect(() => {
    let was = startOf(vis())
    const set = () => {
      const list = places(),
        start = startOf(vis()),
        own = list.findIndex(s => s.id === st.current.target)
      const k =
        !here.current || (goal.current === was && st.current.target === HOME)
          ? start
          : own >= 0
            ? own
            : nearest(
                list.map(s => s.pan),
                offset(seat(st.current.target).stop),
              )
      was = start
      goal.current = k
      setRow({ n: list.length, at: k })
      dive.engine.current?.setPan(panAt(list, k))
    }
    set()
    addEventListener('resize', set)
    return () => removeEventListener('resize', set)
  }, [mobile, dive.shown]) // eslint-disable-line react-hooks/exhaustive-deps
  // Where one stop fills the screen, a name comes up from behind the dunes when its computer arrives, goes down when it leaves, and
  // takes the style of the computer in the middle. Where several are in view they all come up with the zoom, and then stand still.
  const showNames = (now?: boolean) => {
    const mine = goal.current < 0 ? 0 : seat(st.current.target).stop
    dive.engine.current?.showNames(i => wide() || i === mine, now || wide())
  }
  const plainName = () => {
    if (named.current >= 0) dive.engine.current?.setName(named.current, named.current, true)
    named.current = -1
  } // back to the project's own
  useEffect(() => {
    showNames(!active)
  }, [active, row, dive.shown]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!active) return
    if (wide()) return plainName()
    const id = row.at < 0 ? null : places()[row.at]?.id,
      own = id ? ownName(id) : -1,
      e = dive.engine.current,
      was = named.current
    if (!e || (id && own < 0)) return
    if (id) e.setName((named.current = seat(id).stop), own)
    else if (was >= 0) {
      e.setName(was, was)
      named.current = -1
    }
  }, [active, row]) // eslint-disable-line react-hooks/exhaustive-deps
  // the text comes in with the zoom itself: it stands where the finger has brought it, forward or back
  const near = useRef({ text: FAINT, car: FAINT })
  const veil = () => {
    const n = near.current,
      k = 1 - smooth(0, 0.12, dive.engine.current?.progress ?? 0)
    if (text.current) {
      text.current.style.opacity = String(Math.min(n.text * k, FULL))
      text.current.style.translate = `0 ${(1 - n.text) * 28}px`
    }
    if (car.current) car.current.style.opacity = String(Math.min(n.car * k, FULL))
  }
  useEffect(veil, []) // eslint-disable-line react-hooks/exhaustive-deps
  // The names come up from behind the dunes in the same movement, and the row, if it was left somewhere else, slides back to
  // its start on the way out: the small monitor always shows the same picture. Everything here follows the zoom, so it runs
  // backwards as well.
  const here = useRef(active),
    left = useRef(0)
  here.current = active
  useEffect(() => {
    const e = dive.engine.current
    if (!e) return
    if (active) e.setPan(panAt(places(), goal.current), true)
    else left.current = e.panNow
  }, [active, dive.ready]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () =>
      around.onFrame(({ p, quad, H }) => {
        const t = Math.max(FAINT, smooth(0.5, 0.88, p)),
          c = Math.max(FAINT, smooth(0.7, 0.95, p))
        if (t !== near.current.text || c !== near.current.car) {
          near.current = { text: t, car: c }
          veil()
        }
        const e = dive.engine.current
        if (!e || here.current) return
        const home = panAt(places(), startOf(vis())),
          k = smooth(0.45, 1, p),
          xs = quad.map(q => warp(H, q)[0]),
          l = Math.max(xs[0], xs[3]),
          r = Math.min(xs[1], xs[2])
        const seen: [number, number] =
          k > 0 ? [clamp(-l / (r - l) - 0.06, 0, 1), clamp((innerWidth - l) / (r - l) + 0.06, 0, 1)] : [0, 1]
        e.approach(REDUCED ? 1 : smooth(0.48, 0.96, p), home + (left.current - home) * k, seen)
        if (p < 0.48) plainName() // behind the dunes: the next time it comes up as the project's own
        if (p > 0) return
        dive.rest()
        left.current = home // back at the start: the first one is next again
        const start = startOf(vis())
        if (goal.current !== start) {
          goal.current = start
          setRow(r => ({ ...r, at: start }))
          showNames(true)
        }
        if (st.current.target !== HOME) {
          dive.setTarget(HOME)
          setTargetState(HOME)
        }
      }),
    [around.onFrame],
  ) // eslint-disable-line react-hooks/exhaustive-deps
  // the one click path — pointer or Enter/Space on a focused screen. It only ever moves the same scroll progress the wheel
  // moves, so straightening, DoF, covers and worlds behave identically; a wheel mid-tween cancels it and keeps the p it reached.
  const go = (id: string | null, inside: boolean) => {
    if (scroll.level !== 'desert') return // a screen can hold focus while the meadow owns the wheel
    const p = dive.engine.current?.progress ?? 0
    if (p < SELECT_BELOW) {
      if (!id) return
      select(id)
      setHover(null)
      scroll.tween(PASS[0])
    } else if (parked(p)) scroll.tween(inside ? 1 : 0)
  }

  // A tap or a sideways swipe in the last moment of the zoom already means the desert: the zoom hurries, and it is done on arrival.
  const reach = useRef<{ tap?: [number, number]; step?: number } | null>(null)
  useEffect(() => {
    if (active || !lit) return
    reach.current = null
    const onTap = (ev: MouseEvent) => {
      if (!ev.detail || (ev.target as HTMLElement).closest?.('button, a')) return
      reach.current = { tap: [ev.clientX, ev.clientY] }
      scroll.hurry()
    }
    const onSwipe = (ev: Event) => {
      const { phase, dx } = (ev as CustomEvent<Slide>).detail
      if (phase === 'start') scroll.hurry()
      if (phase === 'end') reach.current = { step: -Math.sign(dx) }
    }
    addEventListener('click', onTap)
    addEventListener('slide', onSwipe)
    return () => {
      removeEventListener('click', onTap)
      removeEventListener('slide', onSwipe)
    }
  }, [active, lit])

  // hover over a projected screen selects it; a scroll from rest with nothing hovered picks the nearest; a click dives in
  useEffect(() => {
    if (!active) return
    const hit = (x: number, y: number) => {
      const e = dive.engine.current!
      x += (e.size[0] - innerWidth) / 2
      y += BLEED.top + (e.size[1] - innerHeight - BLEED.top - BLEED.bottom) / 2 // viewport -> scene px: the scene is centred, and can be laid out wider than the screen
      let best = st.current.target,
        bestD = Infinity
      for (const { id } of SEATS) {
        const q = e.projectQuad(id)
        if (inQuad(q, x, y, 6)) return { id, inside: true }
        const [cx, cy] = centroid(q),
          d = Math.hypot(cx - x, cy - y)
        if (d < bestD) {
          bestD = d
          best = id
        }
      }
      return { id: best, inside: false }
    }
    const onMove = (ev: PointerEvent) => {
      pointer.current = [ev.clientX, ev.clientY]
      const e = dive.engine.current
      if (!e || MOBILE || e.progress >= SELECT_BELOW) return // no hover under a finger
      const h = hit(ev.clientX, ev.clientY)
      setHover(h.inside ? h.id : null)
      if (h.inside && h.id !== st.current.target) select(h.id)
    }
    const onWheel = () => {
      const e = dive.engine.current
      if (!e || e.progress >= SELECT_BELOW || st.current.hover) return
      if (MOBILE) return
      const h = hit(pointer.current[0], pointer.current[1])
      if (h.id !== st.current.target) select(h.id)
    }
    // at rest: the screen under the pointer, down to its cover. At the cover: on it -> through the pane, off it -> back out.
    // Anywhere else (mid-dive, inside a site) a click is not a navigation. e.detail 0 = a keyboard-activated button: `go` has it.
    // A phone's cover fills the screen, and has a Back button: every tap goes in.
    // Where one stop fills the screen, the side zones move the row.
    const onClick = (ev: MouseEvent) => {
      const e = dive.engine.current
      if (!e || !ev.detail || (ev.target as HTMLElement).closest?.('button, a')) return
      if (e.progress >= SELECT_BELOW)
        return go(null, MOBILE || inBox(coverOf(st.current.target), ev.clientX, ev.clientY))
      const h = hit(ev.clientX, ev.clientY)
      if (h.inside && (wide() || goal.current < 0 || h.id === st.current.target)) go(h.id, false)
      else if (h.inside)
        select(h.id) // the other one of a pair, at the side: it comes to the middle first
      else if (!wide()) {
        if (ev.clientX < ZONE * innerWidth) step(-1)
        else if (ev.clientX > (1 - ZONE) * innerWidth) step(1)
      }
    }
    // the row is in the hand: one to one with the finger, caught where it is even in mid-glide, softer past either end, and let
    // go at the finger's speed to the stop it was thrown at. One gesture is one stop.
    let grab: { pan: number; i: number; dx: number } | null = null,
      begun = false
    const onSlide = (ev: Event) => {
      const e = dive.engine.current,
        { phase, dx: raw0, v } = (ev as CustomEvent<Slide>).detail
      if (!e) return
      const list = places()
      if (phase === 'start' || !begun)
        grab =
          list.length > 1 && e.progress < SELECT_BELOW && !st.current.arrived
            ? { pan: e.panNow, i: goal.current, dx: raw0 }
            : null
      begun = phase !== 'end'
      if (!grab) return
      const dx = raw0 - grab.dx
      const lo = list[0].pan,
        hi = list[list.length - 1].pan,
        w = e.coverWidth,
        raw = grab.pan - dx / w,
        room = innerWidth / w
      const soft = (x: number) => (x * room * 0.55) / (room + 0.55 * x)
      const at = REDUCED ? grab.pan : raw < lo ? lo - soft(lo - raw) : raw > hi ? hi + soft(raw - hi) : raw
      if (phase !== 'end') return e.setPan(at)
      const thrown =
        Math.abs(v) > FLICK ? -Math.sign(v) : Math.abs(dx) > innerWidth * 0.12 ? -Math.sign(dx) : 0
      // a drag that turns back before it ends stays where it began
      const d = thrown && Math.sign(thrown) === -Math.sign(dx) ? thrown : 0,
        i = after(grab.i, d)
      grab = null
      moveTo(i, raw < lo || raw > hi ? 0 : clamp(-v / w, -4, 4))
    }
    const e0 = reach.current
    reach.current = null
    const replay = e0
      ? setTimeout(() => {
          // after the scene has taken its new size
          if (e0.step) return step(e0.step)
          const [clientX, clientY] = e0.tap!,
            el = document.elementFromPoint(clientX, clientY)
          const b = el?.closest<HTMLElement>('button, a')
          if (b) b.click()
          else onClick({ clientX, clientY, detail: 1, target: el ?? document.body } as unknown as MouseEvent)
        }, 50)
      : 0
    // two computers in the middle: the finger that starts a dive near one of them means that one
    const onDown = (ev: PointerEvent) => {
      if ((ev.target as HTMLElement).closest?.('button:not(.hit), a')) return
      const h = hit(ev.clientX, ev.clientY)
      if (MOBILE && goal.current < 0 && dive.engine.current!.progress < 0.001 && seat(h.id).stop === 0)
        aim(h.id)
      press.current = { id: h.inside ? h.id : null, till: performance.now() + 60 }
    }
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'ArrowLeft') step(-1)
      else if (ev.key === 'ArrowRight') step(1)
    }
    addEventListener('keydown', onKey)
    addEventListener('pointermove', onMove, { passive: true })
    addEventListener('pointerdown', onDown, { passive: true })
    addEventListener('wheel', onWheel, { passive: true })
    addEventListener('click', onClick)
    addEventListener('slide', onSlide)
    return () => {
      clearTimeout(replay)
      removeEventListener('keydown', onKey)
      removeEventListener('pointermove', onMove)
      removeEventListener('pointerdown', onDown)
      removeEventListener('wheel', onWheel)
      removeEventListener('click', onClick)
      removeEventListener('slide', onSlide)
      setHover(null)
    }
  }, [active]) // eslint-disable-line react-hooks/exhaustive-deps

  const away = useRef(new Set<string>()) // the screens outside the picture: nothing of theirs is moved or drawn
  useEffect(
    () =>
      dive.onFrame(({ p, targetId }: FrameInfo) => {
        if (targetId === 'demo' && p > 0.3) setCalm(c => Math.max(c, 1))
        if (targetId !== st.current.target) setTargetState(targetId) // engine.setTarget from outside (window.__site) stays in sync
        const e = dive.engine.current!
        veil()
        text.current!.style.visibility = p > 0.12 ? 'hidden' : ''
        if (p <= 0.12)
          PROJECTS.forEach((_, i) => {
            const el = ones.current[i]
            if (el)
              el.style.transform = `translateX(${dive.project(0.5 + offset(i) + drift(i, e.panNow, vis()), 0.9, 1)[0].toFixed(1)}px)`
          }) // each text belongs to its stop and moves with it
        const a = p >= ARRIVE
        if (a !== st.current.arrived) setArrived(a)
        const k = parked(p)
        if (k !== st.current.park) setPark(k)
        const dim = 1 - smooth(0.2, 0.5, p),
          now = performance.now()
        const dt = Math.min(0.05, (now - (lastT.current || now)) / 1000)
        lastT.current = now
        for (const { id, two } of SEATS) {
          if (e.isOff(id)) {
            if (!away.current.has(id)) {
              away.current.add(id)
              for (const cb of subs.current[id]) cb({ p: 0, box: [0, 0, 0, 0], at: [0, 0] })
              glows.current[id]!.style.opacity = '0'
            }
            continue
          }
          away.current.delete(id)
          const want =
              st.current.hover === id || (two && goal.current >= 0 && id === targetId && !wide()) ? 1 : 0,
            tau = want ? 0.22 : 0.42
          hoverAmt.current[id] += (want - hoverAmt.current[id]) * (1 - Math.exp(-dt / tau))
          const hv = hoverAmt.current[id]
          const q = e.projectQuad(id),
            xs = q.map(c => c[0]),
            ys = q.map(c => c[1]),
            [cx, cy] = centroid(q)
          const g = glows.current[id]
          if (g) {
            g.style.transform = `translate(${cx - 100}px, ${cy - 70}px) scale(${(Math.max(...xs) - Math.min(...xs)) / 80})`
            g.style.opacity = String(
              (0.45 + 0.35 * hv) * dim * (press.current.id === id && now < press.current.till ? 1.15 : 1),
            )
          }
          place(boxes.current[id], xs, ys) // the keyboard stand-in tracks the glass; the pointer is hit-tested against the quad itself
          // the world's viewport-sized layer follows the glass centroid, clamped so it always covers the visible glass (and stays
          // within ±30% so its 160% box always covers the viewport); the layer is where the world lays itself out, so `box` is in its px
          const [W, H] = e.size,
            x0 = Math.max(Math.min(...xs), 0),
            x1 = Math.min(Math.max(...xs), W),
            y0 = Math.max(Math.min(...ys), 0),
            y1 = Math.min(Math.max(...ys), H)
          const tx = clamp(cx - W / 2, Math.max(x1 - W, -0.3 * W), Math.min(x0, 0.3 * W)),
            ty = clamp(cy - H / 2, Math.max(y1 - H, -0.3 * H), Math.min(y0, 0.3 * H))
          console.assert(
            tx <= x0 + 0.5 && tx + W >= x1 - 0.5 && ty <= y0 + 0.5 && ty + H >= y1 - 0.5,
            '[desert] world must cover its glass',
            id,
            tx,
            ty,
            x0,
            y0,
            x1,
            y1,
          )
          const f: WorldFrame = {
            p: id === targetId ? p : 0,
            box: [Math.min(...xs) - tx, Math.min(...ys) - ty, Math.max(...xs) - tx, Math.max(...ys) - ty],
            at: [tx, ty],
          }
          for (const cb of subs.current[id]) cb(f)
        }
      }),
    [dive.onFrame],
  ) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => onState({ target, arrived }), [target, arrived]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <DiveScene
      dive={dive}
      className="desert"
      inert={!active}
      style={{
        pointerEvents: active ? 'auto' : 'none',
        cursor: mobile || hover || park ? 'pointer' : 'default',
      }}
      before={SEATS.map(({ id, project }) => (
        <div
          key={id}
          className={`glow ${id}`}
          style={{ '--a': project.colors[0] } as CSSProperties}
          ref={el => {
            glows.current[id] = el
          }}
        >
          <div className="glow-in" />
        </div>
      ))}
      overlays={SEATS.map(s => {
        const { id, c, project } = s,
          mine = target === id
        return {
          id,
          mode: 'reveal' as const,
          node: (
            <Screen
              s={s}
              dive={dive}
              onFrame={feeds[id]}
              arrived={arrived && mine}
              powered={lit}
              covered={!mine && dive.p > 0.6}
              chosen={active && lit && mine}
              diving={dive.p >= 0.1}
            >
              {(c.world ?? defaultWorld(project))({
                onFrame: feeds[id],
                arrived: arrived && mine,
                calm,
                awake: active && !MOBILE,
                diving: active && mine && dive.p > 0.1,
              })}
            </Screen>
          ),
        }
      })}
    >
      {SEATS.map(({ id, c, project }) => (
        <button
          key={id}
          ref={el => {
            boxes.current[id] = el
          }}
          className="hit"
          tabIndex={active ? 0 : -1}
          onClick={() => go(id, id === st.current.target)}
          aria-label={`Enter ${project.name}${c.label ? ` ${c.label}` : ''}`}
        />
      ))}
      {row.n > 1 && (
        <div
          className="carousel"
          ref={el => {
            car.current = el
            veil()
          }}
        >
          <button
            className={`chev l ${row.at === 0 ? 'off' : ''}`}
            onClick={() => step(-1)}
            aria-label="previous"
          >
            &lsaquo;
          </button>
          <button
            className={`chev r ${row.at === row.n - 1 ? 'off' : ''}`}
            onClick={() => step(1)}
            aria-label="next"
          >
            &rsaquo;
          </button>
          <div className="dots">
            {Array.from({ length: row.n }, (_, i) => (
              <span key={i} className={i === row.at || (row.at < 0 && i < FIRST) ? 'on' : ''} />
            ))}
          </div>
        </div>
      )}
      <div className="desert-text" ref={text}>
        <h1 className="h-name">Things I built</h1>
        {PROJECTS.map((p, i) => (
          <div
            key={p.id}
            ref={el => {
              ones.current[i] = el
            }}
            className="h-one"
          >
            <div>
              <p>{p.line}</p>
              {p.more && <p className="h-more">{p.more}</p>}
              <p className="h-links">
                {p.links.map(l => (
                  <Out key={l.href} href={l.href} icon={l.icon}>
                    {l.label}
                  </Out>
                ))}
              </p>
            </div>
          </div>
        ))}
      </div>
    </DiveScene>
  )
}
