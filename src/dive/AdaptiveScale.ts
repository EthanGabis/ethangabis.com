const FRAME = 16.7 // ms, a 60 Hz display
const LATE = 21 // ms: an average gap above this means that the frames do not keep up
const SETTLE = 1500 // ms between two changes, so that one hitch never starts an oscillation
const TRY_AGAIN = 5000 // ms of full frame rate before a step back up, and twice as long before each next one

export interface Pace {
  watched: boolean // the scene is the one on screen, in a visible tab
  resting: boolean // the dive stands at one of its ends
  idle: boolean // nothing moves
}

// The render scale: fewer pixels when frames are late. The painting is photographic and has grain, so a step down looks a
// little softer and not blocky. A display with vsync never shows how much time is left, so the way back up is a try.
// Each one waits longer than the last, and none is the last: a computer that was busy for a minute gets its pixels back.
export class AdaptiveScale {
  value = 1
  private readonly phone: boolean
  private average = FRAME
  private lastFrame = 0
  private changedAt = 0
  private tries = 0
  private settled = false
  private behind = false // frames were late, and the picture has not stood still since

  constructor(phone: boolean) {
    this.phone = phone
  }

  // called once per frame; true when `value` has changed
  update(now: number, { watched, resting, idle }: Pace): boolean {
    const gap = now - this.lastFrame
    this.lastFrame = now
    // a hidden tab's frames are throttled, which says nothing about the GPU
    if (!watched || gap <= 0 || gap > 200) {
      this.average = FRAME
      this.changedAt = now
      return false
    }
    // slow and capped: a page that loads behind a cover blocks a few frames, and that must not soften the painting
    this.average += (Math.min(gap, 34) - this.average) * 0.04
    if (!this.changedAt) this.changedAt = now
    if (now - this.changedAt < SETTLE) return false
    const next = this.phone ? this.nextOnPhone(resting) : this.nextOnDesktop(now, idle)
    if (next === this.value) return false
    this.value = next
    this.changedAt = now
    this.average = FRAME
    return true
  }

  // A phone changes its sharpness only at rest. When fewer pixels do not make it faster, the phone itself holds the frame
  // rate down (Low Power Mode: 30 a second), so it gets them all back for good.
  private nextOnPhone(resting: boolean) {
    if (this.settled || !resting) return this.value
    if (this.value < 1 && this.average > 28) {
      this.settled = true
      return 1
    }
    return this.value === 1 && this.average > LATE ? 0.8 : this.value
  }

  private nextOnDesktop(now: number, idle: boolean) {
    // A new size costs a few frames itself, so it waits until nothing moves.
    if (this.average > LATE) this.behind = true
    if (!idle) return this.value
    if (this.behind) {
      this.behind = false
      return this.value === 1 ? 0.8 : 0.65
    }
    const canTry = this.value < 1 && this.average < 17.5
    if (!canTry || now - this.changedAt <= TRY_AGAIN * 2 ** this.tries) return this.value
    this.tries++
    return this.value === 0.65 ? 0.8 : 1
  }
}
