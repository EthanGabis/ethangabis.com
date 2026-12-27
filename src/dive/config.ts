// What a scene gives to the engine, and what the engine reports in every frame. Positions are fractions of the painting.
export type Quad = [[number, number], [number, number], [number, number], [number, number]] // clockwise from the top left
export type LayerKind = 'sky' | 'mtn' | 'mid' | 'fg' | 'plain'

// one plane of the painting
export interface DiveLayer {
  url: string
  exponent: number // it zooms by zoom^exponent: 0 stands still, 1 goes with the front plane
  kind?: LayerKind // mid: has the lake. fg: has the detail picture
  preScale?: number // it is drawn this much larger than the frame, which gives it a margin
  amp?: number // the cursor's parallax, as a fraction of the front plane's. Default: by kind (AMPLITUDE in DiveEngine.ts)
  pan?: number // the share of setPan() that it follows. Default: 1
  stars?: boolean // its bright specks twinkle, and there are more stars over its dark parts, above `horizon`
  moon?: { cx: number; cy: number; r: number } // no stars in front of it
  // A floor: its exponent goes from `far` at the row y0 to `near` at the row y1, so the ground under an object moves with it.
  ground?: [far: number, near: number, y0: number, y1: number]
  mirror?: boolean // past the painting's edge it goes on as its own reflection
  stamps?: Stamp[] // its picture is a sheet of figures, and only these are drawn, back to front
}

// a figure from a sheet (its box there), set down with its point `from` at `to`, k times its size
export interface Stamp {
  box: [number, number, number, number]
  from: [number, number]
  to: [number, number]
  k: number
}

// a name in the sky
export interface Mark {
  x: number // its middle
  baseline: number
  cap: number // the height of its capitals
  sink: number // how far it goes down until the ground hides all of it
  paint: (x: CanvasRenderingContext2D, cap: number, cx: number, y: number) => void // in px
  // Live: characters stream through the letters. Then the paint gives light and not colour, on black: red is the letters,
  // green the same a little blurred, and blue the glow around them. At most one word is live.
  live?: boolean
}

export interface DiveConfig {
  layers: DiveLayer[] // back to front
  backplate?: string // the whole painting, flat: shown first, and under the planes
  plateLayer?: number // the plane that the backplate goes with. Default: the first 'mid', else the front
  lake?: string // a mask: white is water
  detail?: { url: string; rect: [number, number, number, number]; sourceScale: number } // a sharper picture of one part

  // the screens that a dive can go into
  targets: {
    id: string
    quad: Quad
    layer?: number // default: the front
    coverSize?: [number, number] // px of a box that is mapped onto the glass
    radius?: [number, number, number, number] // of the glass's corners, in fractions of the painting's width
    straighten?: { start: number; end: number }
  }[]
  focusTargetId: string
  straighten: { start: number; end: number } // the progress in which the camera turns square to the glass

  nameTexture?: Title
  // Names that stand on the back plane, behind the next one. The first `stops` words stand `gap` apart. Each of the others
  // can take the place of one of them (DiveEngine.setName).
  marks?: {
    fonts: string[]
    words: Mark[]
    stops: number
    gap: number
    pan: number // the share of setPan() that they follow
    follow: (stop: number, pan: number, visible: number) => [number, number] // how far one is from its place
  }

  wide?: boolean // the painting goes on to both sides as its own reflection
  cover?: 'all' // on an iPhone the painting ends at the page's end, and not at the browser's bar (src/bleed.ts)
  lift?: number // the painting stands this much higher
  overscan?: number // it is this much larger than the window, so that no edge shows when the camera turns
  pan?: number // the first setPan()
  horizon?: number // the row of the ridge
  parallax?: number // how far the painting follows the cursor
  dofMagnification: number // how much the enlargement of a picture adds to its blur
  reducedMotion?: boolean
  lite?: boolean // for a phone: half the samples of the blur
}

// Words on the back plane, under the layer `behindLayerIndex`, with a smaller line below. Sizes are capital heights.
export interface Title {
  text: string
  font: string
  color: string
  x: number // the left edge
  baseline: number
  cap: number
  behindLayerIndex: number
  sub?: { text: string; font: string; color: string; cap: number; gap: number } // cap and gap in caps of the title
  // In a tall window every word has its own line, and x is a fraction of the visible width. The words get smaller until the
  // last one ends behind the mountain. peak: the mountain's left outline, as [row, x] from the top down.
  portrait?: { x: number; baseline: number; cap: number; lineGap: number; peak: [number, number][] }
}

export interface FrameInfo {
  p: number
  targetId: string
  quad: number[][] // the target's glass before the camera straightens
  H: number[] // the straightening
  cover: number // the share of the viewport that the glass covers
}
