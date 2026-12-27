export const ARRIVE = 0.995 // the progress at which the page of a project has the screen and the pointer
export const PASS = [0.82, 1] as const // on the way through the pane, the cover gets larger, blurs and fades

// A page only hears about its own dive: p is 0 while another computer is the target.
export interface WorldFrame {
  p: number
  at: [number, number] // where its viewport-sized layer stands, in px of the viewport
  box: [number, number, number, number] // its glass, in px of that layer: left, top, right, bottom
}
export type Feed = (listener: (f: WorldFrame) => void) => () => void

export interface WorldProps {
  onFrame: Feed
  arrived: boolean
  calm: number // how many quiet moments the desert has had: the heavy pages load one by one, in those
  awake: boolean // the desert is open, and its pages may move
  diving: boolean // on the way into this very one
}
