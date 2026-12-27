const SINK_MS = 170 // a name that arrives also waits this long, so that it and the one that leaves take turns
const RISE_MS = 380

interface Name {
  cell: number // the word on the sheet that it shows
  wanted: number // the word that it changes to when it is out of sight
  shown: boolean
  dips: boolean // goes down and comes up again with the same word
  up: number // 0: behind the ground, 1: in its place
  wait: number // ms
}

// The names behind the ridge, one for each stop. Each one can go down behind the ground and come up again, and changes its
// word while nobody sees it. It can change its mind on the way.
export class NameMotion {
  readonly names: Name[]
  private last = 0

  constructor(stops: number) {
    this.names = Array.from({ length: stops }, (_, i) => ({
      cell: i,
      wanted: i,
      shown: true,
      dips: false,
      up: 1,
      wait: 0,
    }))
  }

  setWord(stop: number, cell: number, atOnce: boolean) {
    const name = this.names[stop]
    if (!name) return
    if (name.wanted === cell && !atOnce) name.dips = name.up === 1
    else name.wanted = cell
    this.begin(atOnce)
  }

  show(isShown: (stop: number) => boolean, atOnce: boolean) {
    this.names.forEach((name, stop) => {
      const shown = isShown(stop)
      if (shown && !name.shown) name.wait = SINK_MS
      name.shown = shown
    })
    this.begin(atOnce)
  }

  private begin(atOnce: boolean) {
    this.last = performance.now()
    if (!atOnce) return
    for (const name of this.names) {
      name.cell = name.wanted
      name.dips = false
      name.up = name.shown ? 1 : 0
    }
  }

  // true while one of them moves
  step(now: number): boolean {
    const dt = Math.min(Math.max(now - this.last, 0), 50)
    this.last = now
    let moves = false
    for (const name of this.names) {
      const leaves = !name.shown || name.dips || name.cell !== name.wanted
      if (name.up > 0 && leaves) {
        name.up = Math.max(0, name.up - dt / SINK_MS)
        name.wait = 0
        moves = true
      } else if (name.shown && name.up < 1) {
        if (name.wait > 0) name.wait -= dt
        else name.up = Math.min(1, name.up + dt / RISE_MS)
        moves = true
      }
      if (!name.up) {
        name.cell = name.wanted
        name.dips = false
      }
    }
    return moves
  }
}
