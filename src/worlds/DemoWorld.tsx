import { useEffect, useRef, useState } from 'react'
import { keepRoom, relayEsc, useIframe, type Feed } from './shared'

const START_MS = 800 // enough to build its shaders, before the desert is open
const SPILL_MS = 4000 // the fluid pours its first colors, and then the picture behind the pane can hold still
type DemoHooks = { reveal(): void; unreveal(): void; pause(on: boolean): void }

// The Engram demo, started bare (only the fluid) behind the pane. Its UI comes in at the end of its own dive and leaves on
// the way back. It mounts early and stays. `awake`: the desert is open, so the fluid shows on the small screen; `on`: this is the dive's target.
export function DemoWorld({
  onFrame,
  mount,
  awake,
  on,
}: {
  onFrame: Feed
  mount: boolean
  awake: boolean
  on: boolean
}) {
  const { ref, ok } = useIframe('/demo/index.html')
  useEffect(() => {
    const on = () => keepRoom(ref.current?.contentWindow)
    addEventListener('mobilechange', on)
    addEventListener('resize', on)
    return () => {
      removeEventListener('mobilechange', on)
      removeEventListener('resize', on)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useRef(false)
  const hooks = () =>
    (ref.current?.contentWindow as (Window & { __demo?: DemoHooks }) | null | undefined)?.__demo
  const [loaded, setLoaded] = useState(false),
    spilled = useRef(false)
  useEffect(() => {
    if (!loaded) return
    if (on || (awake && !spilled.current)) hooks()?.pause(false)
    if (on) {
      spilled.current = true
      return
    }
    const t = setTimeout(
      () => {
        if (awake) spilled.current = true
        hooks()?.pause(true)
      },
      spilled.current ? 0 : awake ? SPILL_MS : START_MS,
    )
    return () => clearTimeout(t)
  }, [loaded, awake, on]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () =>
      onFrame(({ p }) => {
        const d = hooks()
        if (!d) return
        const want = p >= 0.9 // the cover's words are gone by now
        if (want !== shown.current) {
          shown.current = want
          if (want) d.reveal()
          else d.unreveal()
        }
      }),
    [onFrame],
  ) // eslint-disable-line react-hooks/exhaustive-deps
  if (ok === false) return <div className="site missing">The demo did not load.</div>
  if (!mount || !ok) return null // the pale ground of .hole-world.demo shows until the fluid fades in
  return (
    <iframe
      ref={ref}
      className={`site fade ${loaded ? 'live' : ''}`}
      src="/demo/index.html?bare=1"
      title="Engram demo"
      onLoad={ev => {
        relayEsc(ev)
        keepRoom(ref.current?.contentWindow)
        setLoaded(true)
      }}
    />
  )
}
