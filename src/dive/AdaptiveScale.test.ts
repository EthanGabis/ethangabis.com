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
  it('goes down after late frames, one step at a time, and never in a movement', () => {
    const scale = new AdaptiveScale(false)
    let now = run(scale, 1000, 2.5, 33)
    expect(scale.value).toBe(1)
    now = run(scale, now, 1, 16.7, still)
    expect(scale.value).toBe(0.8)
    now = run(scale, now, 5, 33)
    run(scale, now, 1, 16.7, still)
    expect(scale.value).toBe(0.65)
  })
  it('does not go down for one long frame', () => {
    const scale = new AdaptiveScale(false)
    let now = run(scale, 1000, 5, 16.7)
    scale.update((now += 180), moving)
    run(scale, now, 5, 16.7)
    expect(scale.value).toBe(1)
  })
  it('waits longer for each try to go up, but always gets there', () => {
    const scale = new AdaptiveScale(false)
    let now = run(scale, 1000, 3, 33)
    now = run(scale, now, 7, 16.7, still)
    expect(scale.value).toBe(1)
    now = run(scale, now, 3, 33)
    now = run(scale, now, 7, 16.7, still)
    expect(scale.value).toBe(0.8)
    run(scale, now, 6, 16.7, still)
    expect(scale.value).toBe(1)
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
