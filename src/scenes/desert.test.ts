import { afterEach, describe, expect, it, vi } from 'vitest'

// The desert is made from the list of projects when the modules load. `count`: with stand-ins up to so many projects.
async function desert(count = 0) {
  vi.resetModules()
  history.replaceState(null, '', count ? `/?projects=${count}` : '/')
  return { ...(await import('./field')), ...(await import('./row')), ...(await import('../projects')) }
}
afterEach(() => history.replaceState(null, '', '/'))

const DESKTOP = 0.9 // the part of the painting's width that a wide window shows
const PHONE = 0.3

describe('the places of the computers', () => {
  it('do not move when a project is added', async () => {
    const before = await desert(),
      after = await desert(7)
    expect(after.PROJECTS).toHaveLength(7)
    expect(after.SEATS.slice(0, before.SEATS.length).map(s => s.quad)).toEqual(before.SEATS.map(s => s.quad))
    expect(after.HOME).toBe(before.HOME)
  })
  it('do not overlap', async () => {
    const { SEATS } = await desert(8)
    const glasses = SEATS.map(({ quad }) => quad.map(([x]) => x)).sort((a, b) => a[0] - b[0])
    glasses.slice(1).forEach((xs, i) => expect(Math.min(...xs)).toBeGreaterThan(Math.max(...glasses[i])))
  })
  it('have one id each', async () => {
    const { SEATS } = await desert(8)
    expect(new Set(SEATS.map(s => s.id)).size).toBe(SEATS.length)
  })
})

describe('the names', () => {
  it('stand still in a wide window', async () => {
    const { drift } = await desert()
    expect(drift(0, 0.3, DESKTOP)).toBe(0)
  })
  it('go no further than the outer computers of their stop', async () => {
    const { drift, SEATS } = await desert()
    const xs = SEATS.filter(s => s.stop === 0).map(s => s.x)
    expect(drift(0, 9, PHONE)).toBeCloseTo(Math.max(...xs))
    expect(drift(0, -9, PHONE)).toBeCloseTo(Math.min(...xs))
  })
})

describe('the row', () => {
  it('has a place for every computer on a phone', async () => {
    const { placesOf, SEATS } = await desert(5)
    expect(placesOf(PHONE).map(place => place.id)).toEqual(SEATS.map(s => s.id))
  })
  it('does not move in a window that shows all of it', async () => {
    const { placesOf } = await desert()
    expect(placesOf(1)).toHaveLength(1)
  })
  it('has all stops within reach in a wide window', async () => {
    const { placesOf, offset, PROJECTS } = await desert(8)
    const pans = placesOf(DESKTOP).map(place => place.pan)
    for (const stop of PROJECTS.keys())
      expect(Math.min(...pans.map(pan => Math.abs(pan - offset(stop))))).toBeLessThan(DESKTOP / 2)
    expect(pans).toEqual([...pans].sort((a, b) => a - b))
  })
  it('starts at the front computer of the first project, with a neighbour on each side', async () => {
    const { startOf, HOME, placesOf } = await desert()
    const places = placesOf(PHONE),
      start = startOf(PHONE)
    expect(places[start]).toEqual({ pan: 0, id: HOME })
    expect(places[start - 1].pan).toBeLessThan(0)
    expect(places[start + 1].pan).toBeGreaterThan(0)
    expect(startOf(DESKTOP)).toBe(0)
  })
})
