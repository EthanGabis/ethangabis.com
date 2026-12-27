import { useEffect, useRef, useState } from 'react'
import { ahead, configUrls } from './dive/images'
import { useDive } from './dive/useDive'
import { Meadow, MEADOW } from './scenes/Meadow'
import { Desert, DESERT } from './scenes/Desert'
import { HOME } from './scenes/field'
import { Left, Links, ProjectBar } from './Chrome'
import { opening } from './opening'
import { Debug, DEBUG } from './debug'
import { MOBILE } from './mobile'
import { scroll } from './scroll'
import { PASS } from './worlds/shared'

const LIT = 0.8 // meadow progress: the machines switch on, so they are open when you arrive
const REST = 0.03 // so near its end a movement counts as over: the next step back is a new one
const NEAR = 0.9 // meadow progress: the glass fills the screen, and the page's buttons change over
type Scene = 'meadow' | 'desert'

// Scene router. Levels: meadow -> desert -> a site. The desert lives on the meadow's monitor glass, so meadow p=1 is desert
// p=0 by construction; a site is the desert at p=1 with the wheel handed to the iframe.
export default function App() {
  const [scene, setScene] = useState<Scene>('meadow')
  const [ds, setDs] = useState<{ target: string; arrived: boolean }>({ target: HOME, arrived: false })
  const [mobile, setMobile] = useState(MOBILE) // a coarse pointer in portrait (src/mobile.ts): the carousel desert, the back pill
  useEffect(() => {
    const on = () => setMobile(MOBILE)
    addEventListener('mobilechange', on)
    return () => removeEventListener('mobilechange', on)
  }, [])
  // Everything loads behind the dark tube (index.html): both scenes, every picture of theirs on the graphics chip. Then the page opens
  // once, on the live scene, and it can be used at once. Nothing is added or changed after that. On a very slow line it opens with
  // what there is.
  const [late, setLate] = useState(false)
  useEffect(() => {
    ;[MEADOW, DESERT].flatMap(configUrls).forEach(u => ahead(u, true))
    const t = setTimeout(setLate, 9000, true)
    return () => clearTimeout(t)
  }, [])
  const meadow = useDive(MEADOW, scene === 'meadow')
  const desert = useDive(DESERT, scene === 'desert', !(MOBILE ? meadow.ready || late : meadow.shown)) // a phone keeps little room for pictures: one scene after the other
  const steady = meadow.shown && ((meadow.ready && desert.ready) || late)
  useEffect(() => {
    if (steady) void opening(meadow.engine.current!, desert.engine.current)
  }, [steady]) // eslint-disable-line react-hooks/exhaustive-deps
  const sceneRef = useRef(scene)
  sceneRef.current = scene
  const dsRef = useRef(ds)
  dsRef.current = ds
  const prevP = useRef(0)
  const [near, setNear] = useState(false),
    [lit, setLit] = useState(false) // near: the buttons change over; lit: the machines are on
  const diveOut = useRef(false) // leaving the desert via Esc/crumb: the meadow dives back out; via wheel-up: it stays parked on the glass

  // handoff: the meadow has straightened onto the glass -> hand over to the desert at 0. Rising edge only: coming back
  // parks the meadow at p=1, which must not re-trigger.
  useEffect(
    () =>
      meadow.onFrame(({ p }) => {
        if (p >= 0.995 && prevP.current < 0.995 && sceneRef.current === 'meadow') setScene('desert')
        // Until you arrive the desert is one still picture that only grows: its scene is not drawn again and no
        // page in it is laid out while the zoom moves. Only the machines' shutters open, which costs the compositor nothing.
        setNear(p > NEAR)
        setLit(p > LIT)
        prevP.current = p
      }),
    [meadow.onFrame],
  ) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = meadow.engine.current,
      d = desert.engine.current
    if (!steady || !(scene === 'desert' ? d : m)) return // the desert's engine is built a beat after the meadow's: bind once it is there (this re-runs)
    // the desert has a third stop: the cover, where a dive is readable before the pass-through
    if (scene === 'desert') m?.setProgress(1) // exactly 1: the last scroll step can leave it a hair short, and then the hidden meadow draws forever
    if (scene === 'desert')
      scroll.bind(
        'desert',
        0,
        p => d!.setProgress(p),
        dir => {
          if (dir < 0 && d!.progress < 0.01) {
            diveOut.current = false
            setScene('meadow')
          }
        },
        [0, PASS[0], 1],
      )
    else {
      const parked = m!.progress > 0.5
      scroll.bind(
        'meadow',
        parked ? 1 : 0,
        p => m!.setProgress(p),
        dir => {
          if (dir > 0 && m!.progress >= 0.995) setScene('desert')
        },
      )
      if (parked && diveOut.current) scroll.tween(0)
    }
  }, [scene, steady, meadow.ready, desert.ready]) // eslint-disable-line react-hooks/exhaustive-deps

  const leave = () => {
    desert.engine.current?.setProgress(0)
    diveOut.current = true
    setScene('meadow')
  }
  const esc = () => {
    // one step back: through the pane to the desert at rest, then out to the meadow
    if (sceneRef.current !== 'desert') return scroll.tween(0)
    if (scroll.p > REST) scroll.tween(0)
    else leave()
  }
  const back = () => {
    // the back button, one level at a time: site -> its cover -> the desert at rest -> the meadow
    if (sceneRef.current !== 'desert') return scroll.tween(0)
    if (dsRef.current.arrived) scroll.tween(PASS[0])
    else if (scroll.p > REST) scroll.tween(0)
    else leave()
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') esc()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => scroll.lock(ds.arrived), [ds.arrived]) // inside a site the iframe owns the wheel
  return (
    <div className="root">
      {DEBUG && <Debug meadow={meadow} desert={desert} />}
      <Meadow
        dive={meadow}
        on={steady}
        mobile={mobile}
        screen={
          <Desert
            dive={desert}
            active={scene === 'desert'}
            lit={lit}
            around={meadow}
            mobile={mobile}
            onState={setDs}
          />
        }
      />
      {/* one for each scene: what fades out keeps its own buttons */}
      <Links on={!near && meadow.p < 0.1} onProjects={() => scroll.tween(1)} />
      <Links small on={near && desert.p < 0.1} />
      <button
        className={`back ${near && !ds.arrived ? 'on' : ''}`}
        inert={scene !== 'desert' || ds.arrived}
        onClick={back}
        aria-label="Back"
      >
        <Left />
        <span>Back</span>
      </button>
      <ProjectBar project={ds.arrived ? ds.target : null} onBack={back} />
    </div>
  )
}
