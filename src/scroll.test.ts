import { beforeEach, expect, it, vi } from 'vitest'

const FRAME = 16
let scroll: typeof import('./scroll').scroll
let p = 0
let edges: number[] = []

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'performance', 'setTimeout', 'clearTimeout'] })
  vi.resetModules()
  ;({ scroll } = await import('./scroll'))
  edges = []
  scroll.bind(
    'desert',
    0,
    v => (p = v),
    direction => edges.push(direction),
    [0, 0.82, 1],
  )
})

const wait = (ms: number) => vi.advanceTimersByTime(ms)
const wheel = (deltaY: number) => {
  dispatchEvent(new WheelEvent('wheel', { deltaY, cancelable: true }))
  wait(FRAME)
}
// the fingers push, and then the trackpad sends its own momentum, for longer than the glide takes
const trackpad = (push: number[]) => {
  push.forEach(wheel)
  for (let delta = push[push.length - 1]; Math.abs(delta) > 0.5; delta *= 0.975) wheel(delta)
}
const flick = [4, 12, 25, 38, 45, 45]

it('one flick on a trackpad is one step, and its momentum does nothing more', () => {
  const seen: number[] = []
  scroll.bind(
    'desert',
    0,
    v => seen.push((p = v)),
    () => {},
    [0, 0.82, 1],
  )
  trackpad(flick)
  wait(3000)
  expect(p).toBe(0.82)
  expect(Math.max(...seen)).toBe(0.82)
  trackpad(flick)
  wait(3000)
  expect(p).toBe(1)
})
it('a small push goes back', () => {
  for (const delta of [3, 5, 5, 4]) wheel(delta)
  expect(p).toBeGreaterThan(0)
  wait(3000)
  expect(p).toBe(0)
})
it('one notch of a mouse wheel is one step', () => {
  wheel(120)
  wait(3000)
  expect(p).toBe(0.82)
})
it('a click glides to its stop, and never past it', () => {
  scroll.tween(0.82)
  for (let i = 0; i < 200; i++) {
    wait(FRAME)
    expect(p).toBeLessThanOrEqual(0.82)
  }
  expect(p).toBe(0.82)
})
it('a push past the end goes to the next level', () => {
  trackpad(flick.map(v => -v))
  expect(p).toBe(0)
  expect(edges).toContain(-1)
})
it('does not move while a page has the wheel', () => {
  scroll.lock(true)
  trackpad(flick)
  wait(1000)
  expect(p).toBe(0)
})
