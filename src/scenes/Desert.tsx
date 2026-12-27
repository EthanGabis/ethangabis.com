import { Out } from '../Chrome'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { DiveConfig, FrameInfo, Mark, Quad } from '../dive/config'
import { smooth, warp } from '../dive/math'
import { DiveScene } from '../dive/DiveScene'
import { centroid, inBox, inQuad, place } from '../dive/hit'
import type { Dive } from '../dive/useDive'
import { BLEED } from '../bleed'
import { MOBILE, art } from '../mobile'
import { REDUCED } from '../reduced'
import { scroll, type Slide } from '../scroll'
import { MonitorWorld } from '../worlds/MonitorWorld'
import { DemoWorld } from '../worlds/DemoWorld'
import { MicWorld } from '../worlds/MicWorld'
import { AsciiField } from '../worlds/AsciiField'
import { ARRIVE, PASS, type Feed, type WorldFrame } from '../worlds/shared'
import type { Project } from '../Chrome'
import { demo, mic, monitor } from './marks'
import { MicLogo } from '../mic/MicLogo'
import { MIC_URL, PAPER_URL, REPO_URL } from '../links'
import '../mic/mic-background.css' // the MIC pill

// The desert: three vintage computers on the dunes at night, each screen a project. The mechanic is the meadow's dive, three
// times, with the house's covers on glass: a frosted pane mapped onto each screen, the site full-size behind it, translated
// with the glass (never scaled), the pane blurring away as you pass through.
const W = 3840, H = 2160
export type ScreenId = 'S1' | 'S2' | 'S3'
const IDS: ScreenId[] = ['S1', 'S2', 'S3']
export const WORLD_NAME: Record<ScreenId, Project> = { S1: 'monitor', S2: 'demo', S3: 'mic' }

type R4 = [number, number, number, number]
// Measured on the 4K painting. Points are fractions of the frame, clockwise from the top left; radii are in 4K px.
const GLASS: Record<ScreenId, Quad> = {
  S1: [[0.15994, 0.55422], [0.24769, 0.55082], [0.24842, 0.67027], [0.16207, 0.67645]],
  S2: [[0.43689, 0.60039], [0.5417, 0.59921], [0.54166, 0.74323], [0.43705, 0.74566]],
  S3: [[0.75834, 0.55115], [0.84602, 0.54955], [0.84626, 0.66856], [0.75964, 0.67151]],
}
const RADIUS: Record<ScreenId, R4> = { S1: [20.0, 33.1, 33.7, 32.3], S2: [27.7, 37.2, 39.9, 38.8], S3: [19.8, 35.3, 35.4, 29.3] }
const HORIZON = 0.463   // the ridge's highest row
const MOON = { cx: 0.4919, cy: 0.23186, r: 0.03183 }
const TEXT_AT = [0.0425, 0.0722]

// The measured quads sit on the glass edge; overdraw by OUT px (at 4K) so no source glass shows at the antialiased slot edge at any zoom.
const OUT = 2
const outset = (q: Quad): Quad => {
  const cx = q.reduce((a, c) => a + c[0] / 4, 0), cy = q.reduce((a, c) => a + c[1] / 4, 0)
  return q.map(([x, y]) => [x + Math.sign(x - cx) * OUT / W, y + Math.sign(y - cy) * OUT / H]) as Quad
}
// Each cover is composed in a fixed logical box of the glass's own aspect (measured from the quad, 4K px), mapped 1:1 onto it.
const COVER_W = 560
const coverSize = (q: Quad): [number, number] => {
  const w = ((q[1][0] - q[0][0] + q[2][0] - q[3][0]) / 2) * W, h = ((q[3][1] - q[0][1] + q[2][1] - q[1][1]) / 2) * H
  return [COVER_W, Math.round(COVER_W * h / w)]
}
// a phone: the carousel's pan that centres a screen (the frame's centre shows image x .5 + pan)
const panTo = (id: ScreenId) => centroid(GLASS[id])[0] - 0.5

// Three planes, back to front: sky (drawn 6% large — the edge margin), dunes, computers. The dunes are a floor: their
// exponent grows from the ridge to the computers' feet, so the ground under a machine moves with it while the far dunes recede. Every screen, cover and glow lives on the computers plane.
// pan: a phone's carousel slides the crop from computer to computer; the far planes slide less, so the pan reads as depth.
const SKY_PRE = 1.06, SKY_EXP = 0.22
const DUNES: R4 = [0.45, 1, 0.53, 0.70]   // from the ridge to the back computers' feet
const SIZE: Record<ScreenId, [number, number]> = { S1: coverSize(GLASS.S1), S2: coverSize(GLASS.S2), S3: coverSize(GLASS.S3) }
// a phone: the project's name stands in the sky behind the dunes and its computer, as the name does behind the mountain
const LIFT = 0.054
const mark = (id: ScreenId, paint: Mark['paint'], baseline: number, cap: number): Mark => ({ x: 0.5 + 0.85 * panTo(id), baseline, cap, paint })
const MARKS = { fonts: ['700 40px "Instrument Sans"', '600 40px "JetBrains Mono"'], words: [mark('S1', monitor, 0.503, 0.067), mark('S2', demo, 0.466, 0.069), mark('S3', mic, 0.51, 0.12)] }
export const DESERT: DiveConfig = {
  layers: [
    // the sky is the plate 1:1, so under the pre-scale its texel c shows at 0.5 + (c − 0.5)·k: the moon's glow follows
    { url: art('desert/desert-plane-sky.webp'), mirror: true, exponent: SKY_EXP, preScale: SKY_PRE, amp: 0.10, stars: true, pan: 0.85,
      moon: { cx: 0.5 + (MOON.cx - 0.5) * SKY_PRE, cy: 0.5 + (MOON.cy - 0.5) * SKY_PRE, r: MOON.r * SKY_PRE } },
    { url: art('desert/desert-plane-dunes.webp'), mirror: true, exponent: 0.60, amp: 0.5, pan: 0.92, ground: DUNES },
    { url: art('desert/desert-plane-computers.webp'), exponent: 1, amp: 1 },
  ],
  backplate: art('desert/desert-4k.webp'), plateLayer: 2,   // the flat painting moves with the computers: its own can never show beside them
  // every glass is square-on and fills the frame when the dive reaches its cover, so the cover reads as a page, not as a photo of one
  targets: IDS.map(id => ({ id, quad: outset(GLASS[id]), radius: RADIUS[id].map(r => r / W) as R4, coverSize: SIZE[id], layer: 2,
    straighten: { start: 0.4, end: PASS[0] - 0.02 } })),
  focusTargetId: 'S2', straighten: { start: 0.4, end: PASS[0] - 0.02 }, horizon: HORIZON, overscan: 1.08, dofMagnification: 1.0, parallax: 0.010,
  pan: MOBILE ? panTo('S2') : 0,
  ...(MOBILE ? { lift: LIFT, marks: MARKS } : {}),
}

// The covers: wordmark row, tagline (≤ 2 lines), paragraph (≤ 3 lines at 34ch), hint — one left-aligned grid (index.css .cover).
// The machines wake together, with a slight ripple left to right, and switch off with the same ripple the other way.
// `backwards`/`forwards` fills hold each screen in its previous state until its turn.
const CRT_ON: Record<ScreenId, string> = { S1: '0ms', S2: '60ms', S3: '120ms' }   // far shorter than the opening itself (340 ms): one event with a ripple, not three
const CRT_OFF: Record<ScreenId, string> = { S1: '120ms', S2: '60ms', S3: '0ms' }
const PHONE_LINE: Record<ScreenId, string> = { S1: 'A look inside the memory.', S2: 'Long-term memory for AI agents.', S3: 'A Hebrew text-to-speech platform.' }
type Cover = { logo: ReactNode; tag: string; text: string; hint: string; tap: string }
const engram = (part: string) => <><div className="cv-mark">Engram</div><div className="cv-sub">{part}</div></>
const COVERS: Record<ScreenId, Cover> = {
  S1: { logo: engram('MONITOR'), tag: 'A year of memory you can fly through.', hint: 'scroll ↓ to enter', tap: 'tap to enter',
    text: 'The memory of one fictional person. Each week is a sun, its days are planets. Open one and read down to the original record.' },
  S2: { logo: engram('DEMO'), tag: 'An agent that remembers a whole life.', hint: 'scroll ↓ to enter', tap: 'tap to enter',
    text: 'Ten fictional people, 14 recorded runs. Watch the agent search a year of memory and build a dashboard from what it finds.' },
  S3: { logo: <a className="glass-white-landing mic-pill cv-pill" href={MIC_URL} target="_blank" rel="noopener"><MicLogo /></a>, tag: 'Hebrew text‑to‑speech that knows the vowels.', hint: 'scroll ↓ to enter', tap: 'tap to enter',
    text: 'Hebrew has no written vowels, so machines mispronounce it. Mic resolves each word’s sound. Wrong one? Click it, say it.' },
}
const FAINT = 0.004   // not seen, but painted: the text is ready before the zoom needs it
const FULL = 0.999    // not 1: there Safari takes the layer apart and paints it again, in the middle of the zoom
const STILL_MS = 1200, RIPE_MS = 900
const WORDS = [PASS[0] + 0.01, PASS[0] + 0.08] as const   // the cover's words fade here, the pane after them
const SELECT_BELOW = 0.03 // target switches only at rest: zoom is about the focus, so a switch mid-dive would jump
// clicking parks at PASS[0] — the cover full-frame, the pass-through not yet started; a second click finishes it
const parked = (p: number) => Math.abs(p - PASS[0]) < 0.02
const coverOf = (id: ScreenId) => document.querySelector(`.cover.${id.toLowerCase()}`)
// a phone: zones this wide at either edge turn the carousel; a glass narrower than this shows only its tagline: the name stands in the sky
const ZONE = 0.24, NARROW = 260
const FLICK = 120   // px/s: a finger faster than this goes the way it moves, however short the drag

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)

// A screen: a full-size world that never scales (it translates with the glass, so its center is behind the glass at rest and
// the site fills the screen at p=1; slightly dimmed at rest), the frosted pane mapped onto the whole glass, the cover's type
// box mapped onto it (the focus straightens it to its own aspect), fixed-pitch scanlines.
function Screen({ id, dive, onFrame, size: [w, h], arrived, mobile, powered, covered, chosen, diving, children }: { id: ScreenId; dive: Dive; onFrame: Feed; size: [number, number]; arrived: boolean; mobile: boolean; powered: boolean; covered: boolean; chosen: boolean; diving: boolean; children: ReactNode }) {
  const world = useRef<HTMLDivElement>(null), pane = useRef<HTMLDivElement>(null), cov = useRef<HTMLDivElement>(null), scan = useRef<HTMLDivElement>(null)
  const crt = useRef<HTMLDivElement>(null)
  // dark → on → off → on …: the first state is dark with no animation (the machines start switched off), and every change
  // after that plays. `seen` is what tells a power-off apart from the initial darkness.
  // A world behind an opaque pane is not painted until it can matter: a moment after its machine is chosen, or when its dive starts.
  const open = id === 'S2' && !MOBILE, [ripe, setRipe] = useState(open)
  useEffect(() => { if (open) return; if (!chosen) return setRipe(false); const t = setTimeout(() => setRipe(true), RIPE_MS); return () => clearTimeout(t) }, [open, chosen])
  const [phase, setPhase] = useState<'dark' | 'on' | 'off'>('dark')
  const seen = useRef(false)
  useEffect(() => { if (powered) { seen.current = true; setPhase('on') } else setPhase(seen.current ? 'off' : 'dark') }, [powered])
  const narrow = useRef(false)
  useEffect(() => onFrame(({ p, at, box }) => {
    const e = dive.engine.current!
    const rest = 1 - smooth(0.5, 0.9, p), k = smooth(WORDS[1], PASS[1], p), kw = smooth(...WORDS, p)   // the words go first, then the pane clears: two titles never show at once
    const ws = world.current!.style
    ws.transform = `translate(${at[0]}px, ${at[1]}px)`
    ws.filter = rest > 0.001 ? `brightness(${1 - 0.12 * rest})` : ''
    const ps = pane.current!.style
    ps.transform = e.getPaneMatrix(id); ps.filter = k > 0 ? `blur(${14 * k}px)` : ''; ps.opacity = String(1 - k)
    if (id === 'S3') ps.setProperty('--k', String(kw))
    const cs = cov.current!.style
    cs.transform = `${e.getCoverMatrix(id)} translate(${w / 2}px, ${h / 2}px) scale(${1 + 0.25 * kw}) translate(${-w / 2}px, ${-h / 2}px)`
    cs.filter = ''; cs.opacity = String(1 - kw)
    crt.current!.style.transform = e.getPaneMatrix(id)   // the dark screen sits exactly on the glass, like the pane
    scan.current!.style.opacity = String((1 - k) * (1 - 0.75 * smooth(0.4, 0.8, p)))   // a screen's lines from a distance, a readable page up close
    const n = MOBILE && box[2] - box[0] < NARROW   // a phone's glass at rest: wordmark + tagline only, the rest as the dive enlarges it
    if (n !== narrow.current) { narrow.current = n; cov.current!.classList.toggle('narrow', n) }
  }), [onFrame]) // eslint-disable-line react-hooks/exhaustive-deps
  const c = COVERS[id]
  return <>
    <div ref={world} className={`hole-world ${id.toLowerCase()} ${!powered ? 'unlit' : ripe || (chosen && diving) ? '' : 'behind'}`} style={{ pointerEvents: arrived ? 'auto' : 'none' }} inert={!arrived}><div className="world-vp">{children}</div></div>
    <div ref={pane} className={`pane ${id.toLowerCase()}`} style={{ width: w, height: h, '--H': `${h}px` } as CSSProperties} />
    {id === 'S1' && <AsciiField onFrame={onFrame} on={powered && !covered} />}
    <div ref={cov} className={`cover ${id.toLowerCase()}`} style={{ width: w, height: h, '--W': `${w}px` } as CSSProperties}>
      <div className="cv-body">{c.logo}<div className="cv-tag">{c.tag}</div><p className="cv-text">{c.text}</p></div>
      <div className="cv-hint">{REDUCED ? 'click to enter' : mobile ? c.tap : c.hint}</div>
    </div>
    {/* the machine's screen: dark until you are inside the desert, then it powers on — a hairline snaps open to full height,
        whites out and fades, leaving the cover behind it. Over the cover, so an off machine shows a screen, not a wordmark.
        Staggered per machine so the three do not blink in unison. */}
    <div ref={crt} className={`crt ${phase}`} style={{ width: w, height: h, '--on': CRT_ON[id], '--off': CRT_OFF[id] } as CSSProperties} aria-hidden><i className="t" /><i className="b" /><span /></div>
    <div ref={scan} className="scan" />
  </>
}

export function Desert({ dive, active, lit, around, mobile, onState }: { dive: Dive; active: boolean; lit: boolean; around: Dive; mobile: boolean; onState: (s: { target: ScreenId; arrived: boolean }) => void }) {
  const [target, setTargetState] = useState<ScreenId>('S2')
  const [hover, setHover] = useState<ScreenId | null>(null)
  // The demo compiles its own shaders, which blocks a frame or more. So it loads at the first moment when nothing moves (on a
  // phone: once you are in the desert), or at the latest during its own dive. Then it stays.
  const [visited, setVisited] = useState(false)
  useEffect(() => {
    if (visited || !dive.ready || (MOBILE && !active)) return
    let at = scroll.p, since = performance.now()
    const t = setInterval(() => { if (scroll.p !== at) { at = scroll.p; since = performance.now() } else if (performance.now() - since > STILL_MS) setVisited(true) }, 200)
    return () => clearInterval(t)
  }, [visited, active, dive.ready])
  // ...and the monitor, a heavier page, at the next such moment in the desert. A phone waits for the monitor's own cover.
  const [early, setEarly] = useState(false)
  useEffect(() => {
    if (early || MOBILE || !active || !visited) return
    let at = scroll.p, since = performance.now()
    const t = setInterval(() => { if (scroll.p !== at) { at = scroll.p; since = performance.now() } else if (performance.now() - since > STILL_MS) setEarly(true) }, 200)
    return () => clearInterval(t)
  }, [early, visited, active])
  const [arrived, setArrived] = useState(false) // p >= ARRIVE: the site owns the viewport and the pointer
  const [park, setPark] = useState(false)   // at a cover every click navigates: in on it, back out off it
  const press = useRef<{ id: ScreenId | null; till: number }>({ id: null, till: 0 })   // 60 ms of brighter glow on mousedown
  const text = useRef<HTMLDivElement>(null), car = useRef<HTMLDivElement>(null)   // car: the phone's carousel chrome (chevrons + dots)
  const ones = useRef<(HTMLDivElement | null)[]>([])   // the phone's three texts
  const glows = useRef<Partial<Record<ScreenId, HTMLDivElement | null>>>({})
  // hover light eases in/out instead of switching: per-screen 0..1, rising with a 220 ms time constant, falling with 420 ms
  const hoverAmt = useRef<Record<ScreenId, number>>({ S1: 0, S2: 0, S3: 0 }); const lastT = useRef(0)
  const boxes = useRef<Partial<Record<ScreenId, HTMLButtonElement | null>>>({})
  const pointer = useRef([innerWidth / 2, innerHeight / 2])
  const st = useRef({ target, hover, arrived, park }); st.current = { target, hover, arrived, park }
  // per-screen frame feeds: a world only ever sees its own dive — while another screen is the target it stays at rest (p=0)
  const subs = useRef<Record<ScreenId, Set<(f: WorldFrame) => void>>>({ S1: new Set(), S2: new Set(), S3: new Set() })
  const feeds = useRef(Object.fromEntries(IDS.map(id => [id, (cb: (f: WorldFrame) => void) => { subs.current[id].add(cb); return () => { subs.current[id].delete(cb) } }])) as Record<ScreenId, Feed>).current

  const select = (id: ScreenId) => { dive.setTarget(id); setTargetState(id) }
  // a phone: the carousel. The target is the index; the crop glides so its glass sits at the screen's centre (the boot config
  // carries the first pan — this only follows changes). Steps come from the side zones and the chevrons; a finger holds the row
  // itself (onSlide below).
  useEffect(() => { dive.engine.current?.setPan(mobile ? panTo(target) : 0, mobile) }, [mobile, target]) // eslint-disable-line react-hooks/exhaustive-deps
  // the text comes in with the zoom itself: it stands where the finger has brought it, forward or back
  const near = useRef({ text: FAINT, car: FAINT })
  const veil = () => {
    const n = near.current, k = 1 - smooth(0, 0.12, dive.engine.current?.progress ?? 0)
    if (text.current) { text.current.style.opacity = String(Math.min(n.text * k, FULL)); text.current.style.translate = `0 ${(1 - n.text) * 28}px` }
    if (car.current) car.current.style.opacity = String(Math.min(n.car * k, FULL))
  }
  useEffect(veil, []) // eslint-disable-line react-hooks/exhaustive-deps
  // On a phone the names come up from behind the dunes in the same movement, and the row, if it was left at a side computer,
  // slides back to the middle on the way out: the small monitor always shows all three. Everything here follows the zoom, so it
  // runs backwards as well.
  const here = useRef(active), left = useRef(panTo('S2')); here.current = active
  useEffect(() => {
    const e = dive.engine.current; if (!e || !MOBILE) return
    if (active) e.setPan(panTo(st.current.target), true); else left.current = e.panNow
  }, [active, dive.ready]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => around.onFrame(({ p, quad, H }) => {
    const t = Math.max(FAINT, smooth(0.5, 0.88, p)), c = Math.max(FAINT, smooth(0.7, 0.95, p))
    if (t !== near.current.text || c !== near.current.car) { near.current = { text: t, car: c }; veil() }
    const e = dive.engine.current; if (!e || !MOBILE || here.current) return
    const mid = panTo('S2'), k = smooth(0.45, 1, p), xs = quad.map(q => warp(H, q)[0]), l = Math.max(xs[0], xs[3]), r = Math.min(xs[1], xs[2])
    const seen: [number, number] = k > 0 ? [clamp(-l / (r - l) - 0.06, 0, 1), clamp((innerWidth - l) / (r - l) + 0.06, 0, 1)] : [0, 1]
    e.approach(REDUCED ? 1 : smooth(0.48, 0.96, p), mid + (left.current - mid) * k, seen)
    if (p > 0) return
    dive.rest(); if (st.current.target !== 'S2') { left.current = mid; select('S2') }   // back at the start: the middle one is next again
  }), [around.onFrame]) // eslint-disable-line react-hooks/exhaustive-deps
  const step = (d: number) => { const i = IDS.indexOf(st.current.target) + d; if (i >= 0 && i < IDS.length && (dive.engine.current?.progress ?? 0) < SELECT_BELOW) select(IDS[i]) }
  // the one click path — pointer or Enter/Space on a focused screen. It only ever moves the same scroll progress the wheel
  // moves, so straightening, DoF, covers and worlds behave identically; a wheel mid-tween cancels it and keeps the p it reached.
  const go = (id: ScreenId | null, inside: boolean) => {
    if (scroll.level !== 'desert') return   // a screen can hold focus while the meadow owns the wheel
    const p = dive.engine.current?.progress ?? 0
    if (p < SELECT_BELOW) { if (!id) return; if (id !== st.current.target) select(id); setHover(null); scroll.tween(PASS[0]) }
    else if (parked(p)) scroll.tween(inside ? 1 : 0)
  }

  // A tap or a sideways swipe in the last moment of the zoom already means the desert: the zoom hurries, and it is done on arrival.
  const reach = useRef<{ tap?: [number, number]; step?: number } | null>(null)
  useEffect(() => {
    if (active || !lit) return
    reach.current = null
    const onTap = (ev: MouseEvent) => { if (!ev.detail || (ev.target as HTMLElement).closest?.('button, a')) return; reach.current = { tap: [ev.clientX, ev.clientY] }; scroll.hurry() }
    const onSwipe = (ev: Event) => { const { phase, dx } = (ev as CustomEvent<Slide>).detail; if (phase === 'start') scroll.hurry(); if (phase === 'end' && MOBILE) reach.current = { step: -Math.sign(dx) } }
    addEventListener('click', onTap); addEventListener('slide', onSwipe)
    return () => { removeEventListener('click', onTap); removeEventListener('slide', onSwipe) }
  }, [active, lit])

  // hover over a projected screen selects it; a scroll from rest with nothing hovered picks the nearest; a click dives in
  useEffect(() => {
    if (!active) return
    const hit = (x: number, y: number) => {
      const e = dive.engine.current!
      x += (e.size[0] - innerWidth) / 2; y += BLEED.top + (e.size[1] - innerHeight - BLEED.top - BLEED.bottom) / 2   // viewport -> scene px: the scene is centred, and can be laid out wider than the screen
      let best: ScreenId = 'S2', bestD = Infinity
      for (const id of IDS) {
        const q = e.projectQuad(id)
        if (inQuad(q, x, y, 6)) return { id, inside: true }
        const [cx, cy] = centroid(q), d = Math.hypot(cx - x, cy - y); if (d < bestD) { bestD = d; best = id }
      }
      return { id: best, inside: false }
    }
    const onMove = (ev: PointerEvent) => {
      pointer.current = [ev.clientX, ev.clientY]
      const e = dive.engine.current; if (!e || MOBILE || e.progress >= SELECT_BELOW) return   // no hover under a finger
      const h = hit(ev.clientX, ev.clientY)
      setHover(h.inside ? h.id : null)
      if (h.inside && h.id !== st.current.target) select(h.id)
    }
    const onWheel = () => {
      const e = dive.engine.current; if (!e || e.progress >= SELECT_BELOW || st.current.hover) return
      const h = hit(pointer.current[0], pointer.current[1]); if (h.id !== st.current.target) select(h.id)
    }
    // at rest: the screen under the pointer, down to its cover. At the cover: on it -> through the pane, off it -> back out.
    // Anywhere else (mid-dive, inside a site) a click is not a navigation. e.detail 0 = a keyboard-activated button: `go` has it.
    // A phone's cover fills the screen, and has a Back button: every tap goes in.
    // A phone at rest: the centred glass dives; another's glass or the side zones turn the carousel instead.
    const onClick = (ev: MouseEvent) => {
      const e = dive.engine.current; if (!e || !ev.detail || (ev.target as HTMLElement).closest?.('button, a')) return
      if (e.progress >= SELECT_BELOW) return go(null, MOBILE || inBox(coverOf(st.current.target), ev.clientX, ev.clientY))
      const h = hit(ev.clientX, ev.clientY)
      if (!MOBILE) { if (h.inside) go(h.id, false) }
      else if (h.inside) { if (h.id === st.current.target) go(h.id, false); else select(h.id) }
      else if (ev.clientX < ZONE * innerWidth) step(-1); else if (ev.clientX > (1 - ZONE) * innerWidth) step(1)
    }
    // the row is in the hand: one to one with the finger, caught where it is even in mid-glide, softer past either end, and let
    // go at the finger's speed to the computer it was thrown at. One gesture is one computer.
    let grab: { pan: number; i: number; dx: number } | null = null, begun = false
    const onSlide = (ev: Event) => {
      const e = dive.engine.current, { phase, dx: raw0, v } = (ev as CustomEvent<Slide>).detail; if (!e || !MOBILE) return
      if (phase === 'start' || !begun) grab = e.progress < SELECT_BELOW && !st.current.arrived ? { pan: e.panNow, i: IDS.indexOf(st.current.target), dx: raw0 } : null
      begun = phase !== 'end'
      if (!grab) return
      const dx = raw0 - grab.dx
      const lo = panTo(IDS[0]), hi = panTo(IDS[IDS.length - 1]), w = e.coverWidth, raw = grab.pan - dx / w, room = innerWidth / w
      const soft = (x: number) => x * room * 0.55 / (room + 0.55 * x)
      const at = REDUCED ? grab.pan : raw < lo ? lo - soft(lo - raw) : raw > hi ? hi + soft(raw - hi) : raw
      if (phase !== 'end') return e.setPan(at)
      const thrown = Math.abs(v) > FLICK ? -Math.sign(v) : Math.abs(dx) > innerWidth * 0.35 ? -Math.sign(dx) : 0
      // a drag that turns back before it ends stays where it began
      const d = thrown && Math.sign(thrown) === -Math.sign(dx) ? thrown : 0, i = clamp(grab.i + d, 0, IDS.length - 1); grab = null
      e.setPan(panTo(IDS[i]), true, raw < lo || raw > hi ? 0 : -v / w)
      if (IDS[i] !== st.current.target) select(IDS[i])
    }
    const e0 = reach.current; reach.current = null
    const replay = e0 ? setTimeout(() => {   // after the scene has taken its new size
      if (e0.step) return step(e0.step)
      const [clientX, clientY] = e0.tap!, el = document.elementFromPoint(clientX, clientY)
      const b = el?.closest<HTMLElement>('button, a'); if (b) b.click(); else onClick({ clientX, clientY, detail: 1, target: el ?? document.body } as unknown as MouseEvent)
    }, 50) : 0
    const onDown = (ev: PointerEvent) => { const h = hit(ev.clientX, ev.clientY); press.current = { id: h.inside ? h.id : null, till: performance.now() + 60 } }
    addEventListener('pointermove', onMove, { passive: true }); addEventListener('pointerdown', onDown, { passive: true }); addEventListener('wheel', onWheel, { passive: true }); addEventListener('click', onClick); addEventListener('slide', onSlide)
    return () => { clearTimeout(replay); removeEventListener('pointermove', onMove); removeEventListener('pointerdown', onDown); removeEventListener('wheel', onWheel); removeEventListener('click', onClick); removeEventListener('slide', onSlide); setHover(null) }
  }, [active]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => dive.onFrame(({ p, targetId }: FrameInfo) => {
    if (targetId === 'S2' && p > 0.3) setVisited(true)
    if (targetId !== st.current.target) setTargetState(targetId as ScreenId) // engine.setTarget from outside (window.__site) stays in sync
    const e = dive.engine.current!, n = dive.project(TEXT_AT[0], TEXT_AT[1], SKY_EXP)
    // clamps keep it on-screen — x below 16:9, y above it (a wide window's cover crop drops the sky point past the top edge); a phone's layout is in index.css
    text.current!.style.transform = MOBILE ? '' : `translate3d(${Math.max(n[0], 40)}px, ${Math.max(n[1], 36)}px, 0)`
    veil()
    text.current!.style.visibility = p > 0.12 ? 'hidden' : ''
    if (MOBILE) IDS.forEach((id, i) => {   // each project's text belongs to its computer: it comes and goes with the row, not on a clock
      const el = ones.current[i]; if (el) el.style.setProperty('--near', String(1 - smooth(0.03, 0.14, Math.abs(e.panNow - panTo(id)))))
    })
    const a = p >= ARRIVE; if (a !== st.current.arrived) setArrived(a)
    const k = parked(p); if (k !== st.current.park) setPark(k)
    const dim = 1 - smooth(0.2, 0.5, p), now = performance.now()
    const dt = Math.min(0.05, (now - (lastT.current || now)) / 1000); lastT.current = now
    for (const id of IDS) {
      const want = st.current.hover === id ? 1 : 0, tau = want ? 0.22 : 0.42
      hoverAmt.current[id] += (want - hoverAmt.current[id]) * (1 - Math.exp(-dt / tau))
      const hv = hoverAmt.current[id]
      const q = e.projectQuad(id), xs = q.map(c => c[0]), ys = q.map(c => c[1]), [cx, cy] = centroid(q)
      const g = glows.current[id]
      if (g) { g.style.transform = `translate(${cx - 100}px, ${cy - 70}px) scale(${(Math.max(...xs) - Math.min(...xs)) / 80})`; g.style.opacity = String((0.45 + 0.35 * hv) * dim * (press.current.id === id && now < press.current.till ? 1.15 : 1)) }
      place(boxes.current[id], xs, ys)   // the keyboard stand-in tracks the glass; the pointer is hit-tested against the quad itself
      // the world's viewport-sized layer follows the glass centroid, clamped so it always covers the visible glass (and stays
      // within ±30% so its 160% box always covers the viewport); the layer is where the world lays itself out, so `box` is in its px
      const [W, H] = e.size, x0 = Math.max(Math.min(...xs), 0), x1 = Math.min(Math.max(...xs), W), y0 = Math.max(Math.min(...ys), 0), y1 = Math.min(Math.max(...ys), H)
      const tx = clamp(cx - W / 2, Math.max(x1 - W, -0.3 * W), Math.min(x0, 0.3 * W)), ty = clamp(cy - H / 2, Math.max(y1 - H, -0.3 * H), Math.min(y0, 0.3 * H))
      console.assert(tx <= x0 + 0.5 && tx + W >= x1 - 0.5 && ty <= y0 + 0.5 && ty + H >= y1 - 0.5, '[desert] world must cover its glass', id, tx, ty, x0, y0, x1, y1)
      const f: WorldFrame = { p: id === targetId ? p : 0, box: [Math.min(...xs) - tx, Math.min(...ys) - ty, Math.max(...xs) - tx, Math.max(...ys) - ty], at: [tx, ty] }
      for (const cb of subs.current[id]) cb(f)
    }
  }), [dive.onFrame]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => onState({ target, arrived }), [target, arrived]) // eslint-disable-line react-hooks/exhaustive-deps


  const worlds: Record<ScreenId, ReactNode> = {
    S1: <MonitorWorld onFrame={feeds.S1} early={early} arrived={arrived && target === 'S1'} />,
    S2: <DemoWorld onFrame={feeds.S2} mount={visited} awake={active && !MOBILE} on={active && target === 'S2' && dive.p > 0.1} />,
    S3: <MicWorld onFrame={feeds.S3} arrived={arrived && target === 'S3'} />,
  }
  return (
    <DiveScene dive={dive} className="desert" inert={!active} style={{ pointerEvents: active ? 'auto' : 'none', cursor: mobile || hover || park ? 'pointer' : 'default' }}
      before={IDS.map(id => <div key={id} className={`glow ${id.toLowerCase()}`} ref={el => { glows.current[id] = el }}><div className="glow-in" /></div>)}
      overlays={IDS.map(id => ({ id, mode: 'reveal' as const, node: <Screen id={id} dive={dive} onFrame={feeds[id]} size={SIZE[id]} arrived={arrived && target === id} mobile={mobile} powered={lit} covered={target !== id && dive.p > 0.6} chosen={active && lit && target === id} diving={dive.p >= 0.1}>{worlds[id]}</Screen> }))}>
      {IDS.map(id => <button key={id} ref={el => { boxes.current[id] = el }} className="hit" tabIndex={active ? 0 : -1} onClick={() => go(id, id === st.current.target)} aria-label={`Enter ${WORLD_NAME[id]}`} />)}
      {mobile && <div className="carousel" ref={car}>
        <button className={`chev l ${target === 'S1' ? 'off' : ''}`} onClick={() => step(-1)} aria-label="previous computer">&lsaquo;</button>
        <button className={`chev r ${target === 'S3' ? 'off' : ''}`} onClick={() => step(1)} aria-label="next computer">&rsaquo;</button>
        <div className="dots">{IDS.map(id => <span key={id} className={id === target ? 'on' : ''} />)}</div>
      </div>}
      {mobile ? <div className="desert-text" ref={text}>
        <h1 className="h-name">Two things I built this year</h1>
        {IDS.map((id, i) => <div key={id} ref={el => { ones.current[i] = el }} className={`h-one ${id === target ? 'on' : ''}`} inert={id !== target}>
          <p>{PHONE_LINE[id]}</p>
          <p className="h-links">{id === 'S3' ? <Out href={MIC_URL} icon="out">hebrew-tts.com</Out> : <><Out href={REPO_URL} icon="github">Code</Out><Out href={PAPER_URL} icon="page">Paper</Out></>}</p>
        </div>)}
      </div> : <div className="desert-text" ref={text}>
        <h1 className="h-name">Two things I built this year</h1>
        <div className="h-list">
        <h2 className="h-project">Engram</h2>
        <p>Long-term memory for AI agents. <span>On Microsoft’s RHELM benchmark it scores 36.4%. The full history in context scores 33.9%, and the next best memory system 33.6%.</span></p>
        <p className="h-links"><Out href={REPO_URL} icon="github">Code</Out><Out href={PAPER_URL} icon="page">Paper</Out></p>
        <h2 className="h-project">Mic</h2>
        <p>A Hebrew text-to-speech platform<span> that chains four AI models for natural speech</span>.</p>
        <p className="h-links"><Out href={MIC_URL} icon="out">hebrew-tts.com</Out></p>
        </div>
      </div>}
    </DiveScene>
  )
}
