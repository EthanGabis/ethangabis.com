import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { smooth } from '../dive/math'
import type { Dive } from '../dive/useDive'
import { MOBILE } from '../mobile'
import { labelOf, PROJECTS } from '../projects'
import { REDUCED } from '../reduced'
import { holdWheel } from '../worlds/Embed'
import { PASS, type Feed } from '../worlds/shared'
import type { Seat } from './field'

const PAINT_AFTER = 900 // ms after a computer is chosen, its page is painted behind the pane
const WORDS = [PASS[0] + 0.01, PASS[0] + 0.08] as const // the words fade first, then the pane clears
// From the layout at rest to the one up close. It is one set of words that moves with the zoom: the title gets smaller, the
// sentence keeps its lines, and the name and the paragraph come into the room they leave.
const OPEN = [0.12, 0.66] as const
const BLUR = 14 // px
const HINT = REDUCED ? 'click to enter' : MOBILE ? 'tap to enter' : 'scroll ↓ to enter'

// ms: the screens switch on one after the other, so close together that it is one event
const ripple = (stop: number) => Math.min(stop, 4) * 60

interface Props {
  seat: Seat
  dive: Dive
  onFrame: Feed
  arrived: boolean // its page is open
  powered: boolean
  covered: boolean // another page is in front of it
  chosen: boolean // a dive would go into it
  diving: boolean
  children: ReactNode // the page
}

// One computer's screen: the page behind the glass, a frosted pane on it, the cover's words, and the tube that switches on.
export function Screen({ seat, dive, onFrame, arrived, powered, covered, chosen, diving, children }: Props) {
  const {
    id,
    c: computer,
    project,
    stop,
    size: [width, height],
  } = seat
  const { engine } = dive
  const world = useRef<HTMLDivElement>(null),
    pane = useRef<HTMLDivElement>(null),
    cover = useRef<HTMLDivElement>(null),
    tube = useRef<HTMLDivElement>(null),
    lines = useRef<HTMLDivElement>(null)

  // A page behind an opaque pane is not painted until it can matter.
  const alwaysPainted = !!computer.live && !MOBILE
  const [painted, setPainted] = useState(alwaysPainted)
  useEffect(() => {
    if (alwaysPainted) return
    if (!chosen) return setPainted(false)
    const timer = setTimeout(() => setPainted(true), PAINT_AFTER)
    return () => clearTimeout(timer)
  }, [alwaysPainted, chosen])

  useEffect(() => {
    if (arrived) return holdWheel(world.current!.querySelectorAll('iframe'))
  }, [arrived])

  // 'dark' is the state before the first time that it is on, and has no animation
  const [phase, setPhase] = useState<'dark' | 'on' | 'off'>('dark')
  useEffect(() => setPhase(before => (powered ? 'on' : before === 'dark' ? 'dark' : 'off')), [powered])

  useEffect(() => {
    let opened = -1
    return onFrame(({ p, at }) => {
      const e = engine.current!
      const distant = 1 - smooth(0.5, 0.9, p),
        passed = smooth(WORDS[1], PASS[1], p),
        read = smooth(...WORDS, p)
      const worldStyle = world.current!.style
      worldStyle.transform = `translate(${at[0]}px, ${at[1]}px)`
      worldStyle.filter = distant > 0.001 ? `brightness(${1 - 0.12 * distant})` : ''
      const onGlass = e.getPaneMatrix(id)
      tube.current!.style.transform = onGlass
      const paneStyle = pane.current!.style
      paneStyle.transform = onGlass
      paneStyle.filter = passed > 0 ? `blur(${BLUR * passed}px)` : ''
      paneStyle.opacity = String(1 - passed)
      paneStyle.setProperty('--k', String(read))
      const coverStyle = cover.current!.style
      coverStyle.transform = `${e.getCoverMatrix(id)} translate(${width / 2}px, ${height / 2}px) scale(${1 + 0.25 * read}) translate(${-width / 2}px, ${-height / 2}px)`
      coverStyle.opacity = String(1 - read)
      // a tube's lines from a distance, a readable page up close
      lines.current!.style.opacity = String((1 - passed) * (1 - 0.75 * smooth(0.4, 0.8, p)))
      const open = smooth(...OPEN, p)
      if (open === opened) return
      opened = open
      coverStyle.setProperty('--z', open.toFixed(4))
    })
  }, [onFrame, engine, id, width, height])

  const look = {
    width,
    height,
    '--W': `${width}px`,
    '--H': `${height}px`,
    '--a': project.colors[0],
    '--b': project.colors[1],
    '--on': `${ripple(stop)}ms`,
    '--off': `${ripple(PROJECTS.length - 1 - stop)}ms`,
  } as CSSProperties
  const paint = !powered ? 'unlit' : painted || (chosen && diving) ? '' : 'behind'
  return (
    <>
      <div
        ref={world}
        className={`hole-world ${id} ${paint}`}
        style={{ pointerEvents: arrived ? 'auto' : 'none' }}
        inert={!arrived}
      >
        <div className="world-vp">{children}</div>
      </div>
      <div ref={pane} className={`pane ${id}`} data-phase={phase} style={look}>
        <i />
      </div>
      {computer.background?.({ onFrame, on: powered && !covered })}
      <div ref={cover} className={`cover ${id}`} data-phase={phase} style={look}>
        <div className="cv-sub">{labelOf(computer)}</div>
        <div className="cv-mark">{computer.logo ?? project.name}</div>
        <div className="cv-tag">{computer.tag}</div>
        <p className="cv-text">{computer.text}</p>
        <div className="cv-hint">{HINT}</div>
      </div>
      {/* in front of the cover, so a screen that is off shows no words */}
      <div ref={tube} className={`crt ${phase}`} style={look} aria-hidden>
        <i className="t" />
        <i className="b" />
        <span />
      </div>
      <div ref={lines} className="scan" />
    </>
  )
}
