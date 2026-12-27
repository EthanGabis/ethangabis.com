import { useEffect, useEffectEvent, useRef, useState, type CSSProperties, type FocusEvent } from 'react'
import type { FrameInfo } from '../dive/config'
import { DiveScene } from '../dive/DiveScene'
import { place } from '../dive/hit'
import { bounds, centroid, clamp, smooth, warp } from '../dive/math'
import type { Dive } from '../dive/useDive'
import { MOBILE } from '../mobile'
import { Pill } from '../Pill'
import { defaultWorld, PROJECTS } from '../projects'
import { REDUCED } from '../reduced'
import { scroll } from '../scroll'
import { ARRIVE, PASS, type Feed, type WorldFrame } from '../worlds/shared'
import { drift, firstOf, offset, SEATS } from './field'
import { FIRST, PAIR } from './row'
import { Screen } from './Screen'
import { useCalm } from './useCalm'
import { useDesertInput } from './useDesertInput'
import { useRow } from './useRow'
import { worldFrame } from './worldFrame'

const FAINT = 0.004 // not seen, but painted, so the text is ready before the zoom needs it
const FULL = 0.999 // not 1: there Safari takes the layer apart and paints it again, in the middle of the zoom
const TEXT_GONE = 0.12 // the progress at which the row's text has faded out
const HOVER = { in: 0.22, out: 0.42 } // s: how fast the light on a computer comes and goes
const GLOW = { width: 80, left: 100, top: 70 } // px: the glass that the light is made for, and the light's middle

// a click stops on the cover, which fills the screen; the next one goes through it
const isParked = (p: number) => Math.abs(p - PASS[0]) < 0.02

// what one computer's page hears: the frames of its own dive
function createFeed() {
  const listeners = new Set<(f: WorldFrame) => void>()
  const on: Feed = listener => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  return { on, send: (f: WorldFrame) => listeners.forEach(listener => listener(f)) }
}
const createParts = () => ({
  feed: createFeed(),
  light: 0, // 0..1, how much the cursor lights it
  away: false, // outside the picture, and told so
  glow: null as HTMLDivElement | null,
  button: null as HTMLButtonElement | null,
})

interface Props {
  dive: Dive
  around: Dive // the scene that has this one on its monitor
  active: boolean
  lit: boolean // the computers are on
  mobile: boolean
  onState: (state: { target: string; arrived: boolean }) => void
}

// A row of old computers on the dunes at night, one stop for each project. A wide window sees a few stops at once, and a
// phone sees one.
export function Desert({ dive, around, active, lit, mobile, onState }: Props) {
  const { engine } = dive
  const row = useRow(dive, active, mobile)
  const { target } = row
  const [arrived, setArrived] = useState(false)
  const [parked, setParked] = useState(false)
  const [calm, setCalm] = useCalm(dive.ready, active)
  // one object per computer, changed in place in every frame
  const all = useRef<Record<string, ReturnType<typeof createParts>>>(null)
  all.current ??= Object.fromEntries(SEATS.map(({ id }) => [id, createParts()]))
  const parts = all.current
  const text = useRef<HTMLDivElement>(null),
    controls = useRef<HTMLDivElement>(null)
  const texts = useRef<(HTMLDivElement | null)[]>([])

  useEffect(() => onState({ target, arrived }), [onState, target, arrived])

  // the one way in and out by a click, a tap or a key. It moves the same progress as the wheel.
  const enter = (id: string | null, inside: boolean) => {
    if (scroll.level !== 'desert') return // a button can keep the focus while the meadow has the wheel
    if (row.isAtRest()) {
      if (!id) return
      row.select(id)
      setHover(null)
      scroll.tween(PASS[0])
    } else if (isParked(engine.current?.progress ?? 0)) scroll.tween(inside ? 1 : 0)
  }
  const { hover, setHover, press } = useDesertInput({ dive, row, active, lit, arrived, enter })

  // The text comes in with the zoom around this scene, and fades with this scene's own.
  const comeIn = useRef({ text: FAINT, controls: FAINT })
  const fadeText = () => {
    const left = 1 - smooth(0, TEXT_GONE, engine.current?.progress ?? 0)
    if (text.current) {
      text.current.style.opacity = String(Math.min(comeIn.current.text * left, FULL))
      text.current.style.translate = `0 ${(1 - comeIn.current.text) * 28}px`
    }
    if (controls.current)
      controls.current.style.opacity = String(Math.min(comeIn.current.controls * left, FULL))
  }

  // While this scene is a picture on the monitor, the zoom around it moves it: the names come up from behind the dunes, and a
  // row that was left somewhere else slides back to its start. All of it follows the zoom, so it runs backwards too.
  const leftAt = useRef(0) // the pan when the desert was left
  const onActive = useEffectEvent(() => {
    const e = engine.current
    if (!e) return
    if (active) row.settle()
    else leftAt.current = e.panNow
  })
  useEffect(() => onActive(), [active, dive.ready])
  const onApproach = useEffectEvent(({ p, quad, H }: FrameInfo) => {
    const next = {
      text: Math.max(FAINT, smooth(0.5, 0.88, p)),
      controls: Math.max(FAINT, smooth(0.7, 0.95, p)),
    }
    if (next.text !== comeIn.current.text || next.controls !== comeIn.current.controls) {
      comeIn.current = next
      fadeText()
    }
    const e = engine.current
    if (!e || active) return
    const home = row.home(),
      near = smooth(0.45, 1, p)
    // the part of the monitor's width that is in view, with a margin
    const xs = quad.map(corner => warp(H, corner)[0]),
      left = Math.max(xs[0], xs[3]),
      width = Math.min(xs[1], xs[2]) - left
    const seen = (x: number, margin: number) => clamp((x - left) / width + margin, 0, 1)
    const rise = REDUCED ? 1 : smooth(0.48, 0.96, p)
    e.approach(
      rise,
      home + (leftAt.current - home) * near,
      near > 0 ? [seen(0, -0.06), seen(innerWidth, 0.06)] : [0, 1],
    )
    if (p < 0.48) row.plainName() // they are behind the dunes now
    if (p > 0) return
    dive.rest()
    leftAt.current = home
    row.reset()
  })
  const { onFrame: onFrameAround } = around
  useEffect(() => onFrameAround(frame => onApproach(frame)), [onFrameAround])

  // the row brings what the keyboard reaches into view; a finger's tap on a link must not move it
  const follow = (id: string) => (ev: FocusEvent) => {
    if (ev.target.matches(':focus-visible') && row.isAtRest()) row.select(id)
  }

  const lastFrame = useRef(0)
  const onDiveFrame = useEffectEvent(({ p, targetId }: FrameInfo) => {
    const e = engine.current!
    row.aim(targetId) // the engine has the last word
    if (p > 0.3 && SEATS.some(({ id, c }) => id === targetId && c.early)) setCalm(n => Math.max(n, 1))
    fadeText()
    text.current!.style.visibility = p > TEXT_GONE ? 'hidden' : ''
    if (p <= TEXT_GONE)
      texts.current.forEach((el, stop) => {
        const [x] = e.projectPoint(0.5 + offset(stop) + drift(stop, e.panNow, innerWidth / e.coverWidth), 0.9)
        if (el) el.style.transform = `translateX(${x.toFixed(1)}px)`
      })
    setArrived(p >= ARRIVE)
    setParked(isParked(p))

    const now = performance.now(),
      dt = Math.min(0.05, (now - (lastFrame.current || now)) / 1000),
      dim = 1 - smooth(0.2, 0.5, p)
    lastFrame.current = now
    for (const { id, two } of SEATS) {
      const part = parts[id]
      if (e.isOff(id)) {
        if (!part.away) {
          part.feed.send({ p: 0, box: [0, 0, 0, 0], at: [0, 0] })
          part.glow!.style.opacity = '0'
        }
        part.away = true
        continue
      }
      part.away = false
      const inMiddle = two && row.at.current !== PAIR && id === targetId && !row.isWide()
      const wanted = hover === id || inMiddle ? 1 : 0
      part.light += (wanted - part.light) * (1 - Math.exp(-dt / (wanted ? HOVER.in : HOVER.out)))
      const quad = e.projectQuad(id),
        { left, right } = bounds(quad),
        [cx, cy] = centroid(quad)
      const pressed = press.current.id === id && now < press.current.until
      const glow = part.glow!.style
      glow.transform = `translate(${cx - GLOW.left}px, ${cy - GLOW.top}px) scale(${(right - left) / GLOW.width})`
      glow.opacity = String((0.45 + 0.35 * part.light) * dim * (pressed ? 1.15 : 1))
      place(part.button, quad)
      part.feed.send(worldFrame(quad, e.size, id === targetId ? p : 0))
    }
  })
  const { onFrame } = dive
  useEffect(() => onFrame(frame => onDiveFrame(frame)), [onFrame])

  return (
    <DiveScene
      dive={dive}
      className="desert"
      inert={!active}
      style={{
        pointerEvents: active ? 'auto' : 'none',
        cursor: mobile || hover || parked ? 'pointer' : 'default',
      }}
      before={SEATS.map(({ id, project }) => (
        <div
          key={id}
          className={`glow ${id}`}
          style={{ '--a': project.colors[0] } as CSSProperties}
          ref={el => {
            parts[id].glow = el
          }}
        >
          <div className="glow-in" />
        </div>
      ))}
      overlays={SEATS.map(seat => {
        const { id, c: computer, project } = seat,
          chosen = target === id,
          world = computer.world ?? defaultWorld(project)
        return {
          id,
          mode: 'reveal',
          node: (
            <Screen
              seat={seat}
              dive={dive}
              onFrame={parts[id].feed.on}
              arrived={arrived && chosen}
              powered={lit}
              covered={!chosen && dive.p > 0.6}
              chosen={active && lit && chosen}
              diving={dive.p >= 0.1}
            >
              {world({
                onFrame: parts[id].feed.on,
                arrived: arrived && chosen,
                calm,
                awake: active && !MOBILE,
                diving: active && chosen && dive.p > 0.1,
              })}
            </Screen>
          ),
        }
      })}
    >
      {SEATS.map(({ id, c: computer, project }) => (
        <button
          key={id}
          ref={el => {
            parts[id].button = el
          }}
          className="hit"
          tabIndex={active && !arrived ? 0 : -1}
          onFocus={follow(id)}
          onClick={() => enter(id, id === target)}
          aria-label={`Enter ${project.name}${computer.label ? ` ${computer.label}` : ''}`}
        />
      ))}
      {row.row.count > 1 && (
        <div
          className="carousel"
          ref={el => {
            controls.current = el
            fadeText()
          }}
        >
          <button
            className="chev l"
            disabled={row.row.at === 0}
            onClick={() => row.step(-1)}
            aria-label="Previous"
          >
            &lsaquo;
          </button>
          <button
            className="chev r"
            disabled={row.row.at === row.row.count - 1}
            onClick={() => row.step(1)}
            aria-label="Next"
          >
            &rsaquo;
          </button>
          <div className="dots">
            {Array.from({ length: row.row.count }, (_, i) => (
              <span key={i} className={i === row.row.at || (row.row.at === PAIR && i < FIRST) ? 'on' : ''} />
            ))}
          </div>
        </div>
      )}
      <div className="desert-text" ref={text}>
        <h2 className="h-name">Things I built</h2>
        {PROJECTS.map(({ id, line, more, links }, i) => (
          <div
            key={id}
            ref={el => {
              texts.current[i] = el
            }}
            className="h-one"
            onFocus={follow(firstOf(i).id)}
          >
            <div>
              <p>{line}</p>
              {more && <p className="h-more">{more}</p>}
              <p className="h-links">
                {links.map(link => (
                  <Pill key={link.href} href={link.href} icon={link.icon}>
                    {link.label}
                  </Pill>
                ))}
              </p>
            </div>
          </div>
        ))}
      </div>
    </DiveScene>
  )
}
