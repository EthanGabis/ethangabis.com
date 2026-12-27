import { expect, it } from 'vitest'
import { inQuad } from './hit'

const quad = [
  [100, 100],
  [200, 120],
  [190, 220],
  [105, 200],
]

it('hits inside a leaning quad, and misses in the corner of its box', () => {
  expect(inQuad(quad, 150, 150)).toBe(true)
  expect(inQuad(quad, 195, 101)).toBe(false)
})
it('gives a finger some room around it', () => {
  expect(inQuad(quad, 97, 150)).toBe(false)
  expect(inQuad(quad, 97, 150, 8)).toBe(true)
})
