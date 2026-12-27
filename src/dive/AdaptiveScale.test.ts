import { describe, expect, it } from 'vitest'
import { AdaptiveScale } from './AdaptiveScale'

const moving = { watched: true, resting: false, idle: false }
const still = { watched: true, resting: true, idle: true }

// runs frames of `gap` ms and returns the time after them
function run(scale: AdaptiveScale, from: number, seconds: number, gap: number, pace = moving) {
  let now = from
  while (now < from + seconds * 1000) scale.update((now += gap), pace)
  return now
}

describe('on a desktop', () => {
  it('keeps every pixel while the frames are on time', () => {
    const scale = new AdaptiveScale(false)
    run(scale, 1000, 20, 16.7)
    expect(scale.value).toBe(1)
  })
  it('goes down when frames are late, one step at a time', () => {
    const scale = new AdaptiveScale(false)
    const now = run(scale, 1000, 2.5, 33)
    expect(scale.value).toBe(0.8)
    run(scale, now, 5, 33)
    expect(scale.value).toBe(0.65)
  })
  it('does not go down for one long frame', () => {
    const scale = new AdaptiveScale(false)
    let now = run(scale, 1000, 5, 16.7)
    scale.update((now += 180), moving)
    run(scale, now, 5, 16.7)
    expect(scale.value).toBe(1)
  })
  it('tries to go up at most twice', () => {
    const scale = new AdaptiveScale(false)
    let now = 1000
    for (let i = 0; i < 5; i++) {
      now = run(scale, now, 8, 33)
      now = run(scale, now, 8, 16.7, still)
    }
    expect(scale.value).toBe(0.65)
  })
  it('ignores the slow frames of a hidden tab', () => {
    const scale = new AdaptiveScale(false)
    run(scale, 1000, 20, 100, { ...moving, watched: false })
    expect(scale.value).toBe(1)
  })
})

describe('on a phone', () => {
  it('changes only at rest', () => {
    const scale = new AdaptiveScale(true)
    const now = run(scale, 1000, 5, 25)
    expect(scale.value).toBe(1)
    run(scale, now, 1, 25, still)
    expect(scale.value).toBe(0.8)
  })
  it('gives all pixels back when the phone itself holds the frame rate at 30', () => {
    const scale = new AdaptiveScale(true)
    run(scale, 1000, 20, 33, still)
    expect(scale.value).toBe(1)
  })
})
