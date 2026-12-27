import { clamp } from '../dive/math'
import { PROJECTS } from '../projects'
import { narrow, offset, SEATS } from './field'

// Where the row of computers can stand. `visible` is the part of the painting's width that the window shows.
export interface Place {
  pan: number
  id: string | null // the computer that stands in the middle, where one stop fills the screen
}

const FREE = { one: 0.145, two: 0.185 } // half the width of a stop with one or two computers, with some room
const SMALL_STEP = 0.1 // a step that moves less than this is not worth making

// A window that is wide enough for several stops keeps them all in view, and moves less, or not at all.
export function stopsOf(visible: number): number[] {
  const last = PROJECTS.length - 1
  const spare = (stop: number) =>
    Math.max(0, visible / 2 - (PROJECTS[stop].computers.length > 1 ? FREE.two : FREE.one))
  if (last === 0) return [0]
  const low = spare(0),
    high = offset(last) - spare(last)
  if (high - low < SMALL_STEP && low > 0) return [(low + high) / 2]
  const all = PROJECTS.map((_, stop) => clamp(offset(stop), low, high))
  return all.filter((v, i) => i === 0 || (v - low > SMALL_STEP && v - all[i - 1] > 0.001))
}

// Where one stop fills the screen, every computer has a place of its own, also each of a pair.
export const placesOf = (visible: number): Place[] =>
  narrow(visible)
    ? SEATS.map(({ x, id }) => ({ pan: x, id }))
    : stopsOf(visible).map(pan => ({ pan, id: null }))

// A pair at the start is first seen from between its two computers: place -1. The first step from there goes to the
// computer on that side.
export const PAIR = -1
export const FIRST = PROJECTS[0].computers.length
export const startOf = (visible: number) => (narrow(visible) && FIRST > 1 ? PAIR : 0)
export const panAt = (places: Place[], at: number) =>
  at === PAIR ? 0 : places[Math.min(at, places.length - 1)].pan
export const after = (at: number, direction: number) => {
  if (at !== PAIR || !direction) return at + direction
  return direction > 0 ? FIRST - 1 : 0
}
export const nearest = (list: number[], v: number) =>
  list.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(list[best] - v) ? i : best), 0)
