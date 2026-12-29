import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Links, ProjectBar } from './Chrome'
import { restartOnContextLoss } from './contextLoss'
import { DEBUG, Debug } from './debug'
import { ahead, configUrls } from './dive/images'
import type { FrameInfo } from './dive/config'
import { useDive } from './dive/useDive'
import { listen } from './listen'
import { MOBILE } from './mobile'
import { opening } from './opening'
import { BackArrow } from './Pill'
import { Desert } from './scenes/Desert'
import { DESERT } from './scenes/desertConfig'
import { HOME } from './scenes/field'
import { MEADOW, Meadow } from './scenes/Meadow'
import { scroll } from './scroll'
import { PASS } from './worlds/shared'
import { startTracking, track } from './track'

// progress of the meadow's dive
const LIT = 0.8 // the computers switch on, so they are open on arrival
const NEAR = 0.9 // the monitor fills the screen, and the buttons change over
const ARRIVED = 0.995 // the desert takes over
const REST = 0.03 // so near its end a movement counts as over
const PATIENCE = 9000 // ms: on a very slow line the page opens with what there is

// The site is a row of levels: the meadow, the desert on the meadow's monitor, and a project on one of the desert's screens.
// The end of one dive is the start of the next, so there is no cut. A project is the desert's dive at its end.
export default function App() {
  const [scene, setScene] = useState<'meadow' | 'desert'>('meadow')
  const [open, setOpen] = useState({ target: HOME, arrived: false })
  const [mobile, setMobile] = useState(MOBILE)
  useEffect(() => listen({ mobilechange: () => setMobile(MOBILE) }), [])
  useEffect(restartOnContextLoss, [])

  // Both scenes load behind the dark tube (index.html). Then the page opens once, and everything on it can be used.
  const [late, setLate] = useState(false)
  useEffect(() => {
    for (const url of [MEADOW, DESERT].flatMap(configUrls)) void ahead(url, true)
    const timer = setTimeout(() => setLate(true), PATIENCE)
    return () => clearTimeout(timer)
  }, [])
  const meadow = useDive(MEADOW, scene === 'meadow')
  // a phone has little memory for pictures, so there one scene follows the other
  const desert = useDive(DESERT, scene === 'desert', !(MOBILE ? meadow.ready || late : meadow.shown))
  // React then removes the page, and index.html shows its plain words
  if (meadow.failed || desert.failed) throw new Error('a painting did not load')
  const steady = meadow.shown && ((meadow.ready && desert.ready) || late)
  const { engine: meadowEngine, onFrame: onMeadowFrame } = meadow
  const { engine: desertEngine } = desert
  useEffect(() => {
    if (steady)
      void opening(meadowEngine.current!, desertEngine.current).then(() => setTimeout(startTracking, 2500))
  }, [steady, meadowEngine, desertEngine])

  const [near, setNear] = useState(false)
  const [lit, setLit] = useState(false)
  const lastP = useRef(0)
  const onFrame = useEffectEvent(({ p }: FrameInfo) => {
    // only on the way in: coming back, the meadow waits at the end of its dive
    if (p >= ARRIVED && lastP.current < ARRIVED && scene === 'meadow') setScene('desert')
    setNear(p > NEAR)
    setLit(p > LIT)
    lastP.current = p
  })
  useEffect(() => onMeadowFrame(frame => onFrame(frame)), [onMeadowFrame])

  // the scroll moves one scene at a time
  const divesOut = useRef(false) // the meadow was entered with a button, so its dive runs back by itself
  useEffect(() => {
    const outer = meadowEngine.current,
      inner = desertEngine.current
    if (!steady || !outer) return
    if (scene === 'desert') {
      if (!inner) return
      outer.setProgress(1) // the last scroll step can leave it a little short, and then the hidden meadow never stops drawing
      const onEdge = (direction: number) => {
        if (direction > 0 || inner.progress >= 0.01) return
        divesOut.current = false
        setScene('meadow')
      }
      scroll.bind('desert', 0, p => inner.setProgress(p), onEdge, [0, PASS[0], 1])
      return
    }
    const wasInside = outer.progress > 0.5
    const onEdge = (direction: number) => {
      if (direction > 0 && outer.progress >= ARRIVED) setScene('desert')
    }
    scroll.bind('meadow', wasInside ? 1 : 0, p => outer.setProgress(p), onEdge)
    if (wasInside && divesOut.current) scroll.tween(0)
  }, [scene, steady, meadow.ready, desert.ready, meadowEngine, desertEngine])
  useEffect(() => {
    if (open.arrived) track('project_opened', { project: open.target })
  }, [open.arrived, open.target])
  useEffect(() => scroll.lock(open.arrived), [open.arrived]) // the page of a project has the wheel for itself

  // One level back: a project, its cover, the desert, the meadow. Escape leaves out the cover.
  const back = (overCover: boolean) => {
    if (scene === 'meadow') return scroll.tween(0)
    if (open.arrived && overCover) return scroll.tween(PASS[0])
    if (scroll.p > REST) return scroll.tween(0)
    desertEngine.current?.setProgress(0)
    divesOut.current = true
    setScene('meadow')
  }
  const onKey = useEffectEvent((ev: KeyboardEvent) => {
    if (ev.key === 'Escape') back(false)
  })
  useEffect(() => listen({ keydown: ev => onKey(ev) }), [])

  return (
    <div className="root">
      {/* the first painting shows these words as a texture */}
      <h1 className="unseen">Ethan Gabis, product designer and developer</h1>
      {DEBUG && <Debug meadow={meadow} desert={desert} />}
      <Meadow
        dive={meadow}
        shown={steady}
        mobile={mobile}
        screen={
          <Desert
            dive={desert}
            around={meadow}
            active={scene === 'desert'}
            lit={lit}
            mobile={mobile}
            onState={setOpen}
          />
        }
      />
      {/* one for each scene, so what fades out keeps its own buttons */}
      <Links on={!near && meadow.p < 0.1} onProjects={() => scroll.tween(1)} />
      <Links small on={near && desert.p < 0.1} />
      <button
        className={`back ${near && !open.arrived ? 'on' : ''}`}
        inert={scene !== 'desert' || open.arrived}
        onClick={() => back(true)}
        aria-label="Back"
      >
        <BackArrow />
        <span>Back</span>
      </button>
      <ProjectBar project={open.arrived ? open.target : null} onBack={() => back(true)} />
    </div>
  )
}
