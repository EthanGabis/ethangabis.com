// What a scene hands to the engine, and what the engine reports back on every frame.
export type Quad = [[number, number], [number, number], [number, number], [number, number]]
export type LayerKind = 'sky' | 'mtn' | 'mid' | 'fg' | 'plain'
export interface DiveLayer {
  url: string
  exponent: number
  kind?: LayerKind // mid: the lake ripples; fg: the detail insert; else plain
  preScale?: number // the plane is drawn this much larger than the frame (edge margin)
  amp?: number // cursor-parallax amplitude, fraction of the front plane's (default by kind: sky .10, mtn .25, mid .55, else 1)
  stars?: boolean // the plane's bright specks twinkle + a sparse procedural star field over its dark sky (above `horizon`)
  moon?: { cx: number; cy: number; r: number } // no stars in front of it (image fractions; r of the width)
  ground?: [number, number, number, number] // a floor: the exponent runs from `far` at row y0 to `near` at row y1 [far, near, y0, y1], so the floor under an object moves with it; `exponent` then only seeds the solver
  mirror?: boolean // past the painting's edge the plane goes on as its own reflection (a sky, a floor)
  stamps?: Stamp[] // the picture is a sheet of figures: each one is drawn at its places, back to front, and nothing else of it
  pan?: number // how much of setPan() this plane slides (default 1; less on far planes, so a pan reads as depth)
}
// a figure cut from a plane's picture (box) and set down again: its point `from` stands at `to`, k times its size
export type Stamp = {
  box: [number, number, number, number]
  from: [number, number]
  to: [number, number]
  k: number
}
// a name in the sky: its middle, baseline and capital height as fractions of the painting, and how it is painted (px)
export type Mark = {
  x: number
  baseline: number
  cap: number
  sink: number
  paint: (x: CanvasRenderingContext2D, cap: number, cx: number, y: number) => void
}

export interface DiveConfig {
  layers: DiveLayer[]
  backplate?: string
  plateLayer?: number // the plane the backplate follows (default: the first 'mid', else the front)
  lake?: string // a mask: white = water
  detail?: { url: string; rect: [number, number, number, number]; sourceScale: number }
  targets: {
    id: string
    quad: Quad
    coverSize?: [number, number]
    layer?: number
    straighten?: { start: number; end: number }
    radius?: [number, number, number, number]
  }[] // quads: image fractions, clockwise from TL, on plane `layer` (default the front); coverSize: logical px of a box mapped 1:1 onto the glass; radius: CRT corner radii (fractions of the image width) — the reveal clip follows them
  focusTargetId: string
  // rides the back plane, drawn under layer behindLayerIndex. `sub`: a companion line drawn into the SAME texture, directly
  // below the name and sharing its left edge — one canvas, one transform, one parallax/zoom/DoF/fade path, occluded
  // identically. sub.cap (its cap height) and sub.gap (name baseline -> sub cap top) are multiples of `cap`.
  // `portrait` (used while the viewport is taller than wide): the words on their own lines, left-aligned at x of the VISIBLE
  // width, cap ≤ `cap` — shrunk so the last line's tail ends inside the occluder, whose left silhouette is `peak`: [row, x]
  // image fractions, top down. baseline: the last line's; lineGap: baseline to baseline, in caps. The sub wraps to the same wedge.
  nameTexture?: {
    text: string
    font: string
    color: string
    x: number
    baseline: number
    cap: number
    behindLayerIndex: number
    sub?: { text: string; font: string; color: string; cap: number; gap: number }
    portrait?: { x: number; baseline: number; cap: number; lineGap: number; peak: [number, number][] }
  }
  // titles under layer 1, each centred at its x, `gap` apart. They zoom with the back plane and slide by `pan`
  marks?: {
    fonts: string[]
    words: Mark[]
    stops: number
    gap: number
    pan: number
    follow: (stop: number, pan: number, vis: number) => [number, number]
  } // the first `stops` words stand `gap` apart; the others can take the place of one of them (DiveEngine.setName)
  wide?: boolean // the painting goes on to both sides as its own reflection
  cover?: 'all' // behind a phone browser's bottom bar (src/bleed.ts): the painting reaches the end of the page; default: it ends at the bar and its `mirror` planes go on
  lift?: number // the painting sits this much higher, fraction of its height
  straighten: { start: number; end: number }
  horizon?: number // row of the ridge: stars stop above it
  dofMagnification: number
  parallax?: number // cursor parallax travel, fraction of the frame (default 0.008)
  reducedMotion?: boolean
  overscan?: number // cover zoom of the whole frame (default OVERSCAN); more when straightening starts early, so no out-of-image edge is ever exposed
  lite?: boolean // a phone: half the DoF taps
  pan?: number // the crop's first sideways slide (see setPan)
}
export interface FrameInfo {
  p: number
  zoom: number
  H: number[]
  s: number
  targetId: string
  quad: number[][]
  cover: number
} // cover: focus glass area / viewport area
