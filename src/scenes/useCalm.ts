import { useEffect, useState } from 'react'
import { MOBILE } from '../mobile'
import { quietFor } from '../quiet'

const STILL = 1200 // ms without a movement
const STAGES = 2

// Counts the quiet moments, up to two. A project's page compiles its own shaders, which blocks a frame or more, so the
// heavy pages load one by one in moments when nothing moves, if possible before the desert opens. A phone waits until the desert is open, and leaves the second
// one to the dive itself.
export function useCalm(ready: boolean, active: boolean) {
  const [calm, setCalm] = useState(0)
  const allowed = !MOBILE || (calm === 0 && active)
  useEffect(() => {
    if (!ready || !allowed || calm >= STAGES) return
    const start = performance.now()
    const timer = setInterval(() => {
      if (Math.min(quietFor(), performance.now() - start) > STILL) setCalm(calm + 1)
    }, 200)
    return () => clearInterval(timer)
  }, [ready, allowed, calm])
  return [calm, setCalm] as const
}
