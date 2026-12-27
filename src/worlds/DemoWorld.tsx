import { useCallback, useEffect, useRef, useState } from 'react'
import { MOBILE } from '../mobile'
import { quietFor } from '../quiet'
import { Embed } from './Embed'
import type { Feed } from './shared'

// what the demo offers to the page around it (public/demo/app.js)
interface DemoHooks {
  reveal(): void
  unreveal(): void
  pause(paused: boolean): void
}

const SPILL = MOBILE ? 800 : 4000 // ms: the fluid pours its first colours, and then it can stand still. A phone's pane hides it.
const STILL = 600 // ms without a movement, before it pours
const TICK = 100 // ms
const REVEAL = 0.9 // the progress at which the cover's words are gone

interface Props {
  onFrame: Feed
  mount: boolean
  on: boolean // this is the dive's target
}

// The Engram demo. It starts with only its fluid, behind the pane. Its controls come in at the end of its own dive, and leave
// on the way back.
export function DemoWorld({ onFrame, mount, on }: Props) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [loaded, setLoaded] = useState(false)
  const poured = useRef(0) // ms
  const hooks = useCallback(
    () => (frame.current?.contentWindow as (Window & { __demo?: DemoHooks }) | null | undefined)?.__demo,
    [],
  )

  // The fluid takes as much of the GPU as the whole desert, so behind the pane it pours only while nothing moves. Most
  // visitors never see it: it is done before they leave the first picture.
  useEffect(() => {
    if (!loaded) return
    if (on) {
      poured.current = SPILL
      return hooks()?.pause(false)
    }
    hooks()?.pause(true)
    const timer = setInterval(() => {
      const pours = poured.current < SPILL && quietFor() > STILL
      hooks()?.pause(!pours)
      if (pours) poured.current += TICK
      else if (poured.current >= SPILL) clearInterval(timer)
    }, TICK)
    return () => clearInterval(timer)
  }, [hooks, loaded, on])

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
