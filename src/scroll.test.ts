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

const wheelEvent = (deltaY: number) => {
  const event = new WheelEvent('wheel', { deltaY, cancelable: true })
  Object.defineProperty(event, 'timeStamp', { value: performance.now() }) // the clock of the test
  return event
}
const wait = (ms: number) => vi.advanceTimersByTime(ms)
const wheel = (deltaY: number) => {
  dispatchEvent(wheelEvent(deltaY))
  wait(FRAME)
}
// the fingers push, and then the trackpad sends its own momentum, for longer than the glide takes
const trackpad = (push: number[]) => {
  push.forEach(wheel)
  for (let delta = push[push.length - 1]; Math.abs(delta) > 0.5; delta *= 0.975) wheel(delta)
}
const flick = [4, 12, 25, 38, 45, 45]
// what the wheels really send: [px of each event, ms between two of them]
const gestures: Record<string, [number[], number]> = {
  'the slowest notch of a mouse': [[4], 0],
  'a mouse that speeds up': [[4, 9, 16, 22], 60],
  'a smooth mouse wheel': [[1, 1, 2, 3, 4, 5, 5, 4, 3, 3, 2, 1], 12],
  'a light swipe': [[1, 2, 4, 7, 9, 10, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1], 8],
  'a short flick': [[3, 9, 18, 22, 20, 17, 14, 11, 8, 5, 3, 1], 8],
  'a violent flick': [[10, 40, 90, 140, 160, 150, 120, 90, 60, 40, 20, 10, 5, 2], 8],
  'a slow drag': [Array<number>(75).fill(5), 8],
}
const play = ([deltas, every]: [number[], number]) => {
  for (const deltaY of deltas) {
    dispatchEvent(wheelEvent(deltaY))
    wait(every)
  }
}

it.each(Object.entries(gestures))('%s is one step, and never turns back', (_, gesture) => {
  const seen: number[] = []
  scroll.bind(
    'desert',
    0,
    v => seen.push((p = v)),
    () => {},
    [0, 0.82, 1],
  )
  play(gesture)
  wait(3000)
  expect(p).toBe(0.82)
  expect(seen).toEqual(seen.toSorted((a, b) => a - b))
})
it('follows a slow hand, twice as far for twice the way', () => {
  const after = (events: number) => {
    scroll.bind(
      'meadow',
      0,
      v => (p = v),
      () => {},
    )
    play([Array<number>(events).fill(5), 8])
    const there = p
    wait(4000)
    scroll.bind(
      'desert',
      0,
      v => (p = v),
      () => {},
    )
    return there
  }
  const once = after(50),
    twice = after(100)
  expect(once).toBeGreaterThan(0.17)
  expect(once).toBeLessThan(0.28)
  expect(twice / once).toBeCloseTo(2, 0)
})
it('keeps its speed when the hand lets go, and never jumps', () => {
  for (const gesture of Object.values(gestures)) {
    const seen = [0]
    scroll.bind(
      'meadow',
      0,
      v => seen.push((p = v)),
      () => {},
    )
    play(gesture)
    wait(4000)
    const speeds = seen.slice(1).map((v, i) => (v - seen[i]) / (FRAME / 1000))
    const jumps = speeds.slice(1).map((v, i) => Math.abs(v - speeds[i]))
    expect(Math.max(...jumps)).toBeLessThan(0.8)
    expect(p).toBe(1)
    scroll.bind(
      'desert',
      0,
      v => (p = v),
      () => {},
    )
  }
})
it('a push the other way turns the glide around', () => {
  play(gestures['a light swipe'])
  wait(150)
  expect(p).toBeGreaterThan(0.1)
  play([[-2, -5, -9, -8, -5, -2], 8])
  wait(3000)
  expect(p).toBe(0)
})
it('a new swipe counts while the last one still has momentum', () => {
  trackpad(flick.map(v => v / 2))
  expect(p).toBe(0.82)
  for (const delta of [2, 5, 9, 9, 6, 3]) wheel(delta)
  wait(3000)
  expect(p).toBe(1)
})
it('an arrow key is one step', () => {
  const press = (key: string) => dispatchEvent(new KeyboardEvent('keydown', { key }))
  press('ArrowDown')
  wait(3000)
  expect(p).toBe(0.82)
  press('ArrowUp')
  wait(3000)
  expect(p).toBe(0)
})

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
it('a hand that only rests on the trackpad moves nothing', () => {
  for (const delta of [1, 2, 2, 1]) wheel(delta)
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
it('knows the end of the push that opened a page from a new one', () => {
  scroll.tween(0.82)
  wait(3000)
  ;[...flick, 43, 42, 41].forEach(wheel)
  const old = (deltaY: number) => {
    wait(FRAME)
    return scroll.isOldPush(wheelEvent(deltaY))
  }
  expect([40, 30, 20, 12, 7, 4, 2].every(old)).toBe(true)
  expect([5, 9, 14].some(delta => !old(delta))).toBe(true)
  wait(1000)
  expect(old(3)).toBe(false)
})
it('late frames, which give many events as one, do not look like a new push', () => {
  flick.forEach(wheel)
  for (let delta = 45; delta > 1; delta *= 0.8) {
    wheel(delta)
    wait(FRAME * 3)
    wheel(delta * 4)
  }
  wait(3000)
  expect(p).toBe(0.82)
})
it('two swipes in a row reach the next level', () => {
  scroll.bind(
    'meadow',
    0,
    v => (p = v),
    direction => edges.push(direction),
  )
  play([[2, 6, 14, 24, 32, 36, 33, 30, 27, 24, 20, 16, 12, 9, 6, 4, 3, 2, 1], 8])
  while (p < 0.95) wait(FRAME)
  play([[3, 9, 18, 22, 20, 17, 14], 8])
  wait(450)
  expect(p).toBe(1)
  expect(edges).toContain(1)
})
