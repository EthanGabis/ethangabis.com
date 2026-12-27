import { useCallback, useEffect, useRef, useState } from 'react'
import { Embed } from './Embed'
import type { Feed } from './shared'

// what the demo offers to the page around it (public/demo/app.js)
interface DemoHooks {
  reveal(): void
  unreveal(): void
  pause(paused: boolean): void
}

const START = 800 // ms: enough to build its shaders, before the desert is open
const SPILL = 4000 // ms: the fluid pours its first colours, and then the picture behind the pane can stand still
const REVEAL = 0.9 // the progress at which the cover's words are gone

interface Props {
  onFrame: Feed
  mount: boolean
  awake: boolean // the desert is open, so the fluid shows on the small screen
  on: boolean // this is the dive's target
}

// The Engram demo. It starts with only its fluid, behind the pane. Its controls come in at the end of its own dive, and leave
// on the way back.
export function DemoWorld({ onFrame, mount, awake, on }: Props) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [loaded, setLoaded] = useState(false)
  const spilled = useRef(false)
  const hooks = useCallback(
    () => (frame.current?.contentWindow as (Window & { __demo?: DemoHooks }) | null | undefined)?.__demo,
    [],
  )

  useEffect(() => {
    if (!loaded) return
    if (on || (awake && !spilled.current)) hooks()?.pause(false)
    if (on) {
      spilled.current = true
      return
    }
    const wait = spilled.current ? 0 : awake ? SPILL : START
    const timer = setTimeout(() => {
      if (awake) spilled.current = true
      hooks()?.pause(true)
    }, wait)
    return () => clearTimeout(timer)
  }, [hooks, loaded, awake, on])

  const revealed = useRef(false)
  useEffect(
    () =>
      onFrame(({ p }) => {
        const demo = hooks()
        if (!demo || p >= REVEAL === revealed.current) return
        revealed.current = p >= REVEAL
        if (revealed.current) demo.reveal()
        else demo.unreveal()
      }),
    [hooks, onFrame],
  )
  return (
    <Embed
      url="/demo/index.html?bare=1"
      title="The Engram demo"
      mount={mount}
      frame={frame}
      onLoad={() => setLoaded(true)}
    />
  )
}
