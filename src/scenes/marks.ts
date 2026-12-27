import type { Mark } from '../dive/config'
import { D as MIC } from '../mic/MicLogo'

// The names that stand in the sky of the phone's desert, each in its own project's lettering and light. `cap` is the height of a
// capital in px, (cx, y) the middle of the word on its baseline.
type Ctx = CanvasRenderingContext2D
type Shape = { draw: (x: Ctx, at?: number) => void; box: [number, number, number, number] } // fills the word in the current style

const sheet = (w: number, h: number) => {
  const c = document.createElement('canvas')
  c.width = Math.ceil(w)
  c.height = Math.ceil(h)
  return c.getContext('2d')!
}
const ramp = (x: Ctx, y0: number, y1: number, stops: [number, string][]) => {
  const g = x.createLinearGradient(0, y0, 0, y1)
  for (const [at, c] of stops) g.addColorStop(at, c)
  return g
}

// the word cut out of whatever `fill` paints, over its own glow
function cut(x: Ctx, s: Shape, glow: [string, number][], fill: (i: Ctx, w: number, h: number) => void) {
  const [l, t, w, h] = s.box
  for (const [color, blur] of glow) {
    x.save()
    x.shadowColor = color
    x.shadowBlur = blur
    x.fillStyle = color
    s.draw(x)
    x.restore()
  }
  const i = sheet(w, h)
  i.save()
  i.translate(-l, -t)
  i.fillStyle = '#fff'
  s.draw(i)
  i.restore()
  i.globalCompositeOperation = 'source-atop'
  fill(i, w, h)
  // a thin light along the upper edges: the letters are objects in the night, not print
  const e = sheet(w, h),
    d = Math.max(1.5, h * 0.012)
  e.save()
  e.translate(-l, -t)
  e.fillStyle = '#fff'
  s.draw(e)
  e.globalCompositeOperation = 'destination-out'
  e.translate(0, d)
  s.draw(e)
  e.restore()
  i.globalAlpha = 0.75
  i.drawImage(e.canvas, 0, 0)
  x.save()
  x.globalCompositeOperation = 'destination-out'
  x.fillStyle = '#000'
  s.draw(x)
  x.restore()
  x.drawImage(i.canvas, l, t)
}
function word(x: Ctx, text: string, cap: number, cx: number, y: number): Shape {
  const font = (px: number) => `700 ${px}px "Instrument Sans"`
  x.font = font(100)
  const em = (100 * cap) / x.measureText('E').actualBoundingBoxAscent
  const set = (c: Ctx) => {
    c.font = font(em)
    c.letterSpacing = `${-0.035 * em}px`
    c.textAlign = 'left'
  }
  set(x)
  const w = x.measureText(text).width,
    l = cx - w / 2
  return {
    draw: c => {
      set(c)
      c.fillText(text, l, y)
    },
    box: [Math.floor(l - 4), Math.floor(y - cap * 1.12), Math.ceil(w + 8), Math.ceil(cap * 1.45)],
  }
}

// a name without a painting of its own: its project's two colours
export const plain =
  (text: string, [a, b]: [string, string]): Mark['paint'] =>
  (x, cap, cx, y) =>
    cut(
      x,
      word(x, text, cap, cx, y),
      [
        [`${b}80`, cap * 0.5],
        [`${a}50`, cap * 0.16],
      ],
      (i, w, h) => {
        i.fillStyle = ramp(i, 0, h, [
          [0, '#ffffff'],
          [0.22, a],
          [0.95, b],
        ])
        i.fillRect(0, 0, w, h)
      },
    )

// Engram's monitor: its cyan, which comes apart into the field of characters on its screen
const CHARS = ' .,:;irs23xftCL5SGAEXPhHM#9&@'
export const monitor: Mark['paint'] = (x, cap, cx, y) =>
  cut(
    x,
    word(x, 'Engram', cap, cx, y),
    [
      ['rgba(91, 43, 214, .55)', cap * 0.5],
      ['rgba(30, 252, 255, .35)', cap * 0.16],
    ],
    (i, w, h) => {
      i.fillStyle = ramp(i, 0, h, [
        [0, '#1a2a7a'],
        [0.55, '#2a1a86'],
        [1, '#3a1796'],
      ])
      i.fillRect(0, 0, w, h)
      const cw = cap * 0.088,
        ch = cw * 1.3
      i.font = `600 ${ch * 1.05}px "JetBrains Mono"`
      i.textAlign = 'center'
      i.textBaseline = 'middle'
      let seed = 7
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
      for (let r = 0; r * ch < h; r++)
        for (let c = 0; c * cw < w; c++) {
          const v = 0.35 + 0.3 * Math.sin(c * 0.33 + r * 0.7) + 0.35 * rnd()
          i.fillStyle = v > 0.82 ? '#ffffff' : v > 0.45 ? '#6ff6ff' : v > 0.25 ? '#c9a6ff' : '#9a72ff'
          i.fillText(
            CHARS[Math.max(4, Math.min(CHARS.length - 1, Math.floor(v * CHARS.length)))],
            (c + 0.5) * cw,
            (r + 0.5) * ch,
          )
        }
      i.fillStyle = ramp(i, 0, h, [
        [0, 'rgba(214, 253, 255, 1)'],
        [0.2, 'rgba(127, 243, 255, 1)'],
        [0.36, 'rgba(112, 226, 255, .85)'],
        [0.52, 'rgba(116, 170, 255, .4)'],
        [0.7, 'rgba(130, 110, 255, .1)'],
      ])
      i.fillRect(0, 0, w, h)
    },
  )

// Engram's demo: the coloured glass of its screen (.pane.demo in index.css), with the screen's fine lines
export const demo: Mark['paint'] = (x, cap, cx, y) =>
  cut(
    x,
    word(x, 'Engram', cap, cx, y),
    [
      ['rgba(158, 128, 255, .5)', cap * 0.5],
      ['rgba(120, 230, 240, .3)', cap * 0.16],
    ],
    (i, w, h) => {
      i.fillStyle = '#f4f2ff'
      i.fillRect(0, 0, w, h)
      for (const [px, py, r, c] of [
        [0.02, 0.1, 0.34, '196, 164, 255'],
        [0.3, 1, 0.3, '52, 208, 240'],
        [0.62, 0.95, 0.3, '158, 128, 255'],
        [0.78, 0, 0.32, '0, 214, 200'],
        [1, 0.8, 0.26, '176, 140, 255'],
      ] as const) {
        const g = i.createRadialGradient(px * w, py * h, 0, px * w, py * h, r * w)
        g.addColorStop(0, `rgba(${c}, .92)`)
        g.addColorStop(0.45, `rgba(${c}, .55)`)
        g.addColorStop(1, `rgba(${c}, 0)`)
        i.fillStyle = g
        i.fillRect(0, 0, w, h)
      }
      i.fillStyle = 'rgba(40, 30, 110, .10)'
      const line = cap * 0.045
      for (let r = 0; r < h; r += line) i.fillRect(0, r, w, line * 0.4)
    },
  )

// Mic: its own logo, white above and blue below, like the first screen of its site
export const mic: Mark['paint'] = (x, cap, cx, y) => {
  const k = cap / 728,
    p = new Path2D(MIC),
    l = cx - 919 * k
  cut(
    x,
    {
      draw: c => {
        c.save()
        c.translate(l, y)
        c.scale(k, k)
        c.fill(p)
        c.restore()
      },
      box: [Math.floor(l - 4), Math.floor(y - 880 * k), Math.ceil(1838 * k + 8), Math.ceil(1010 * k)],
    },
    [
      ['rgba(37, 99, 235, .7)', cap * 0.45],
      ['rgba(120, 190, 255, .35)', cap * 0.14],
    ],
    (i, w, h) => {
      i.fillStyle = ramp(i, 0, h, [
        [0, '#ffffff'],
        [0.34, '#f2f8ff'],
        [0.62, '#7fc0ff'],
        [0.86, '#1f74f5'],
        [1, '#1d4ed8'],
      ])
      i.fillRect(0, 0, w, h)
      const g = i.createRadialGradient(w * 0.5, h * 0.55, 0, w * 0.5, h * 0.55, w * 0.22)
      g.addColorStop(0, 'rgba(255, 255, 255, .55)')
      g.addColorStop(1, 'rgba(255, 255, 255, 0)')
      i.fillStyle = g
      i.fillRect(0, 0, w, h)
    },
  )
}
