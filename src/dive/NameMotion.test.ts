import { beforeEach, expect, it, vi } from 'vitest'
import { NameMotion } from './NameMotion'

let now = 0
beforeEach(() => {
  now = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => now)
})

// steps until nothing moves, and calls `see` after each frame
function play(motion: NameMotion, see = () => {}) {
  for (let i = 0; i < 500; i++) {
    const moves = motion.step((now += 16))
    see()
    if (!moves) return
  }
  throw new Error('it never stops')
}

it('changes a word only while it is behind the ground', () => {
  const motion = new NameMotion(3)
  const [first] = motion.names
  motion.setWord(0, 5, false)
  let before = first.cell
  play(motion, () => {
    if (first.cell !== before) expect(first.up).toBe(0)
    before = first.cell
  })
  expect(first).toMatchObject({ cell: 5, up: 1 })
})
it('goes down and up again for the same word', () => {
  const motion = new NameMotion(1)
  let lowest = 1
  motion.setWord(0, 0, false)
  play(motion, () => (lowest = Math.min(lowest, motion.names[0].up)))
  expect(lowest).toBe(0)
  expect(motion.names[0].up).toBe(1)
})
it('can change its mind on the way down', () => {
  const motion = new NameMotion(1)
  motion.show(() => false, false)
  motion.step((now += 50))
  motion.show(() => true, false)
  play(motion)
  expect(motion.names[0].up).toBe(1)
})
it('lets the old name leave before the new one comes', () => {
  const motion = new NameMotion(2)
  motion.show(stop => stop === 0, true)
  motion.show(stop => stop === 1, false)
  play(motion, () => {
    const [old, next] = motion.names
    if (old.up > 0.1) expect(next.up).toBe(0)
  })
  expect(motion.names.map(name => name.up)).toEqual([0, 1])
})
it('moves nothing when it must be done at once', () => {
  const motion = new NameMotion(1)
  motion.setWord(0, 2, true)
  expect(motion.names[0]).toMatchObject({ cell: 2, up: 1 })
  expect(motion.step((now += 16))).toBe(false)
})
