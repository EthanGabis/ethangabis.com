import { scroll } from './scroll'

// What a real phone does, for a build made with VITE_REPORT=1 and served from the workshop's own machine. In any other build it does nothing.
export const report = (what: object) => {
  if (import.meta.env.VITE_REPORT) fetch('/__report', { method: 'POST', body: JSON.stringify(what) }).catch(() => {})
}

// the page load, in ms: the first paint, the first picture, and the live scene on top of it
if (import.meta.env.VITE_REPORT) {
  const look = () => {
    if (!document.querySelector('#root .stage.ready:not(.desert)')) return void setTimeout(look, 16)
    const pic = performance.getEntriesByType('resource').find(r => /first\/(phone|wide)/.test(r.name)) as PerformanceResourceTiming | undefined
    report({ load: { paint: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? -1), picture: Math.round(pic?.responseEnd ?? -1), live: Math.round(performance.now()) } })
  }
  look()
}

// every movement of the scroll, as its frames: [progress in %, ms since the frame before]
if (import.meta.env.VITE_REPORT) {
  let last = 0, p = 0, still = 0, level = scroll.level, run: [number, number][] = []
  const tick = (now: number) => {
    requestAnimationFrame(tick)
    const gap = now - last, moved = scroll.p !== p || scroll.level !== level; last = now; p = scroll.p; level = scroll.level
    if (moved) still = 0; else if (++still > 45) { if (run.length > 60) send(); run = []; return }
    run.push([Math.round(p * 100), Math.round(gap)])
  }
  const send = () => {
    const g = run.slice(1).map(r => r[1]), s = [...g].sort((a, b) => a - b)
    report({ frames: g.length, median: s[s.length >> 1], p95: s[Math.floor(s.length * 0.95)], worst: s[s.length - 1], over25: g.filter(x => x > 25).length, slow: run.slice(1).filter(r => r[1] > 25).slice(0, 40).join(' '), dpr: devicePixelRatio, w: innerWidth })
  }
  requestAnimationFrame(tick)
}
