import { useEffect, useState } from 'react'
import { MOBILE } from '../mobile'
import { scroll } from '../scroll'

const STILL = 1200 // ms without a movement
const STAGES = 2

// Counts the quiet moments, up to two. A project's page compiles its own shaders, which blocks a frame or more, so the
// heavy pages load one by one in moments when nothing moves. A phone waits until the desert is open, and leaves the second
// one to the dive itself.
export function useCalm(ready: boolean, active: boolean) {
  const [calm, setCalm] = useState(0)
  const allowed = MOBILE ? calm === 0 && active : calm === 0 || active
  useEffect(() => {
    if (!ready || !allowed || calm >= STAGES) return
    let p = scroll.p,
      since = performance.now()
    const timer = setInterval(() => {
      const now = performance.now()
      if (scroll.p !== p) {
        p = scroll.p
        since = now
      } else if (now - since > STILL) setCalm(calm + 1)
    }, 200)
    return () => clearInterval(timer)
  }, [ready, allowed, calm])
  return [calm, setCalm] as const
}
