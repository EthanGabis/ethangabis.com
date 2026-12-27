import { listen } from './listen'
import { scroll } from './scroll'

// How long nothing has moved: not the zoom, and not the hand. Heavy work waits for such a moment, because a visitor who
// moves sees every late frame.
let since = 0
const moved = () => {
  since = performance.now()
}
listen({ pointermove: moved, pointerdown: moved, wheel: moved, keydown: moved, touchmove: moved })

export function quietFor() {
  if (scroll.moving) moved()
  return performance.now() - since
}
