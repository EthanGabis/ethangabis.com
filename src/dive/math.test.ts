import { describe, expect, it } from 'vitest'
import { area, boxQuad, clipRect, easeIn, quadToQuad, roundQuad, springStep, warp } from './math'

const glass = [
  [612, 340],
  [905, 322],
  [918, 560],
  [630, 598],
]

const expectPoints = (points: number[][], expected: number[][]) =>
  points.forEach((point, i) => point.forEach((v, k) => expect(v).toBeCloseTo(expected[i][k], 6)))

describe('quadToQuad', () => {
  it('takes every corner to its corner', () => {
    const H = quadToQuad(glass, boxQuad(1440, 900))
    expectPoints(
      glass.map(corner => warp(H, corner)),
      boxQuad(1440, 900),
    )
  })
  it('is undone by the homography the other way', () => {
    const there = quadToQuad(glass, boxQuad(1440, 900)),
      back = quadToQuad(boxQuad(1440, 900), glass)
    expectPoints([warp(back, warp(there, [700, 450]))], [[700, 450]])
  })
  it('keeps straight lines straight', () => {
    const H = quadToQuad(glass, boxQuad(1440, 900))
    const [a, b, c] = [0, 0.3, 1].map(t => warp(H, [650 + 200 * t, 400 + 100 * t]))
    expect((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])).toBeCloseTo(0, 6)
  })
})

describe('clipRect', () => {
  it('keeps what is inside, and cuts the rest at the edge', () => {
    expect(area(clipRect(glass, 1440, 900))).toBeCloseTo(area(glass))
    expect(area(clipRect(boxQuad(100, 100, -50, -50), 1440, 900))).toBeCloseTo(50 * 50)
  })
  it('gives nothing for a glass that is out of sight', () => {
    expect(clipRect(boxQuad(100, 100, 2000, 0), 1440, 900)).toHaveLength(0)
  })
  it('gives the whole viewport when the glass is larger', () => {
    expect(area(clipRect(boxQuad(5000, 5000, -900, -900), 1440, 900))).toBeCloseTo(1440 * 900)
  })
})

describe('roundQuad', () => {
  it('has sharp corners at the end of the dive', () => {
    expectPoints(roundQuad(glass, [20, 20, 20, 20], 1, 0), glass)
  })
  it('stays inside the quad', () => {
    const rounded = roundQuad(boxQuad(100, 100), [20, 20, 20, 20], 1, 1)
    for (const v of rounded.flat()) {
      expect(v).toBeGreaterThanOrEqual(-1e-9)
      expect(v).toBeLessThanOrEqual(100 + 1e-9)
    }
    expect(area(rounded)).toBeLessThan(100 * 100)
  })
})

describe('springStep', () => {
  const run = (rate: number) => {
    let [x, v] = [1, 0]
    for (let i = 0; i < rate / 2; i++) [x, v] = springStep(x, v, 13, 1 / rate)
    return x
  }
  it('moves the same at 30 and at 120 frames per second', () => {
    expect(run(30)).toBeCloseTo(run(120), 9)
  })
  it('does not pass its goal from rest', () => {
    let [x, v] = [1, 0]
    for (let i = 0; i < 200; i++) {
      ;[x, v] = springStep(x, v, 13, 1 / 60)
      expect(x).toBeGreaterThan(0)
    }
  })
})

it('easeIn starts slowly, and joins the straight line without a jump', () => {
  expect(easeIn(0)).toBe(0)
  expect(easeIn(0.01)).toBeLessThan(0.01)
  expect(easeIn(0.08 - 1e-9)).toBeCloseTo(0.08, 6)
  expect(easeIn(0.5)).toBe(0.5)
})
