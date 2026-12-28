import { clamp } from '../dive/math'
import { PROJECTS } from '../projects'
import { HOME, narrow, offset, SEATS } from './field'

// Where the row of computers can stand. `visible` is the part of the painting's width that the window shows.
export interface Place {
  pan: number
  id: string | null // the computer that stands in the middle, where one stop fills the screen
}

const FREE = [0.145, 0.185, 0.235] // half the width of a stop with one, two or three computers, with some room
const SMALL_STEP = 0.1 // a step that moves less than this is not worth making

// A window that is wide enough for several stops keeps them all in view, and moves less, or not at all.
export function stopsOf(visible: number): number[] {
  const last = PROJECTS.length - 1
  const spare = (stop: number) => Math.max(0, visible / 2 - FREE[PROJECTS[stop].computers.length - 1])
  if (last === 0) return [0]
  const low = spare(0),
    high = offset(last) - spare(last)
  if (high - low < SMALL_STEP && low > 0) return [(low + high) / 2]
  const all = PROJECTS.map((_, stop) => clamp(offset(stop), low, high))
  return all.filter((v, i) => i === 0 || (v - low > SMALL_STEP && v - all[i - 1] > 0.001))
}

// Where one stop fills the screen, every computer has a place of its own, also in a group.
export const placesOf = (visible: number): Place[] =>
  narrow(visible)
    ? SEATS.map(({ x, id }) => ({ pan: x, id }))
    : stopsOf(visible).map(pan => ({ pan, id: null }))

// the row starts with the first project's front computer in the middle
export const startOf = (visible: number) => (narrow(visible) ? SEATS.findIndex(({ id }) => id === HOME) : 0)
export const panAt = (places: Place[], at: number) => places[Math.min(at, places.length - 1)].pan
export const nearest = (list: number[], v: number) =>
  list.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(list[best] - v) ? i : best), 0)
