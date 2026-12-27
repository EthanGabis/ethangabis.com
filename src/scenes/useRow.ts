import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { clamp } from '../dive/math'
import type { Dive } from '../dive/useDive'
import { listen } from '../listen'
import { PROJECTS } from '../projects'
import { firstOf, HOME, narrow, offset, ownName, seat } from './field'
import { after, FIRST, nearest, PAIR, panAt, placesOf, startOf } from './row'

export const AT_REST = 0.03 // progress below which the target can change: the zoom is about the target, so a change in a dive would jump
const EDGE = { select: 0.13, leave: 0.1 } // how near to the side of the picture a computer can stand, before the row moves for it, or gives it up

// The row of computers: where it stands, where it goes, and which computer is the target of a dive. The names in the sky
// follow it.
export function useRow({ engine, setTarget, shown }: Dive, active: boolean, mobile: boolean) {
  const [target, setTargetState] = useState(HOME)
  const [row, setRow] = useState({ count: 1, at: 0 })
  // the same two, as they are at this moment
  const targetNow = useRef(HOME)
  const at = useRef(0)
  const styled = useRef(-1) // the stop whose name wears the style of one of its computers

  const visible = () => innerWidth / (engine.current?.coverWidth ?? innerWidth)
  const isWide = () => !narrow(visible())
  const places = () => placesOf(visible())
  const home = () => panAt(places(), startOf(visible()))
  const isAtRest = () => (engine.current?.progress ?? 0) < AT_REST

  const aim = (id: string) => {
    if (id === targetNow.current) return
    targetNow.current = id
    setTarget(id)
    setTargetState(id)
  }
  const moveTo = (place: number, speed?: number) => {
    const list = places()
    const next = clamp(place, place === startOf(visible()) ? place : 0, list.length - 1)
    const pan = panAt(list, next)
    at.current = next
    setRow({ count: list.length, at: next })
    engine.current?.setPan(pan, true, speed)
    if (next === PAIR) return
    const { id } = list[next]
    const distance = Math.abs(offset(seat(targetNow.current).stop) - pan)
    if (id) aim(id)
    else if (distance > visible() / 2 - EDGE.leave)
      aim(
        firstOf(
          nearest(
            PROJECTS.map((_, i) => offset(i)),
            pan,
          ),
        ).id,
      )
  }
  const step = (direction: number) => {
    if (isAtRest()) moveTo(after(at.current, direction))
  }
  // makes a computer the target, and brings it into view
  const select = (id: string) => {
    aim(id)
    const list = places(),
      own = list.findIndex(place => place.id === id),
      stop = offset(seat(id).stop)
    if (own >= 0) {
      const inPair = at.current === PAIR && own < FIRST
      if (own !== at.current && !inPair) moveTo(own)
    } else if (Math.abs(stop - panAt(list, at.current)) > visible() / 2 - EDGE.select)
      moveTo(
        nearest(
          list.map(place => place.pan),
          stop,
        ),
      )
  }

  // the places depend on the window
  const start = useRef(0)
  const layOut = useEffectEvent(() => {
    const list = places(),
      own = list.findIndex(place => place.id === targetNow.current)
    const untouched = at.current === start.current && targetNow.current === HOME
    start.current = startOf(visible())
    if (!active || untouched) at.current = start.current
    else
      at.current =
        own >= 0
          ? own
          : nearest(
              list.map(place => place.pan),
              offset(seat(targetNow.current).stop),
            )
    setRow({ count: list.length, at: at.current })
    engine.current?.setPan(panAt(list, at.current))
  })
  useEffect(() => {
    layOut()
    return listen({ resize: () => layOut() })
  }, [mobile, shown])

  // Where one stop fills the screen, a name comes up from behind the dunes when its computer arrives, goes down when it
  // leaves, and takes the style of the computer in the middle. Where several stops are in view, the names stand still.
  const showNames = (atOnce = false) => {
    const wide = isWide(),
      mine = at.current === PAIR ? 0 : seat(targetNow.current).stop
    engine.current?.showNames(stop => wide || stop === mine, atOnce || wide)
  }
  const plainName = () => {
    if (styled.current >= 0) engine.current?.setName(styled.current, styled.current, true)
    styled.current = -1
  }
  const showNamesEvent = useEffectEvent(showNames)
  useEffect(() => showNamesEvent(!active), [active, row, shown])
  const styleName = useEffectEvent(() => {
    if (isWide()) return plainName()
    const id = row.at === PAIR ? null : places()[row.at]?.id,
      own = id ? ownName(id) : -1
    if (id && own >= 0) {
      styled.current = seat(id).stop
      engine.current?.setName(styled.current, own)
    } else if (!id && styled.current >= 0) {
      engine.current?.setName(styled.current, styled.current)
      styled.current = -1
    }
  })
  useEffect(() => {
    if (active) styleName()
  }, [active, row])

  // the view goes back to the row's place, after the scene around it has moved it
  const settle = () => engine.current?.setPan(panAt(places(), at.current), true)

  // back to the start, out of sight: the monitor on the desk always shows the same picture
  const reset = () => {
    const first = startOf(visible())
    if (at.current !== first) {
      at.current = first
      setRow(({ count }) => ({ count, at: first }))
      showNames(true)
    }
    aim(HOME)
  }

  return {
    target,
    row,
    targetNow,
    at,
    places,
    home,
    isWide,
    isAtRest,
    aim,
    select,
    moveTo,
    step,
    settle,
    reset,
    plainName,
  }
}
export type Row = ReturnType<typeof useRow>
