import { useEffect, useRef, useState } from 'react'
import { PASS, keepRoom, relayEsc, useIframe, type Feed } from './shared'

// The Engram monitor. The pane in front of it is opaque, so the page loads unseen (`early`: at rest in the desert; else on
// the cover) and then holds still: it draws only from the moment the pane starts to clear. Once loaded it stays, so a second visit is instant.
export function MonitorWorld({
  onFrame,
  early,
  arrived,
}: {
  onFrame: Feed
  early: boolean
  arrived: boolean
}) {
  const [near, setMount] = useState(false),
    mount = near || early
  const [live, setLive] = useState(false)
  const { ref, ok } = useIframe('/monitor/brain.html')
  useEffect(() => {
    const on = () => keepRoom(ref.current?.contentWindow)
    addEventListener('mobilechange', on)
    addEventListener('resize', on)
    return () => {
      removeEventListener('mobilechange', on)
      removeEventListener('resize', on)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const seen = useRef(false),
    rest = useRef<ReturnType<typeof setTimeout>>(undefined)
  const pause = () =>
    (
      ref.current?.contentWindow as (Window & { __pause?: (p: boolean) => void }) | null | undefined
    )?.__pause?.(!seen.current)
  useEffect(
    () =>
      onFrame(({ p }) => {
        // It is a heavy page to start, so it waits until the dive has come to rest on the cover (or goes straight through).
        if (p < PASS[0] - 0.001) {
          clearTimeout(rest.current)
          rest.current = undefined
        } else if (p > PASS[0] + 0.03) setMount(true)
        else rest.current ??= setTimeout(() => setMount(true), 250)
        const now = p > PASS[0] + 0.01
        if (now !== seen.current) {
          seen.current = now
          pause()
        }
      }),
    [onFrame],
  ) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {mount && ok === false && <div className="site missing">The monitor did not load.</div>}
      {mount && ok && (
        <iframe
          ref={ref}
          className={`site fade ${live ? 'live' : ''}`}
          src="/monitor/brain.html"
          title="Engram monitor"
          style={{ pointerEvents: arrived ? 'auto' : 'none' }}
          onLoad={ev => {
            relayEsc(ev)
            keepRoom(ref.current?.contentWindow)
            pause()
            setLive(true)
          }}
        />
      )}
    </>
  )
}
