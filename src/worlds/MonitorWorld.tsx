import { useCallback, useEffect, useRef, useState } from 'react'
import { Embed } from './Embed'
import { PASS, type Feed } from './shared'

type MonitorWindow = Window & { __pause?: (paused: boolean) => void } // in public/monitor/brain.html

const REST = 250 // ms on the cover before the page starts to load
const CLEARS = PASS[0] + 0.01 // the pane starts to clear, so the page must move

// The Engram monitor. It is a heavy page. It loads unseen, behind an opaque pane, and draws nothing until the pane clears.
// early: load it at rest in the desert, and not on the cover.
export function MonitorWorld({ onFrame, early }: { onFrame: Feed; early: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const seen = useRef(false)
  const [reached, setReached] = useState(false)
  const pause = useCallback(() => {
    const page = frame.current?.contentWindow as MonitorWindow | null | undefined
    page?.__pause?.(!seen.current)
  }, [])

  useEffect(() => {
    let rest: ReturnType<typeof setTimeout> | undefined
    const stop = onFrame(({ p }) => {
      if (p < PASS[0] - 0.001) {
        clearTimeout(rest)
        rest = undefined
      } else if (p > PASS[0] + 0.03) setReached(true)
      else rest ??= setTimeout(() => setReached(true), REST)
      if (p > CLEARS === seen.current) return
      seen.current = p > CLEARS
      pause()
    })
    return () => {
      clearTimeout(rest)
      stop()
    }
  }, [onFrame, pause])

  return (
    <Embed
      url="/monitor/brain.html"
      title="The Engram monitor"
      mount={reached || early}
      frame={frame}
      onLoad={pause}
    />
  )
}
