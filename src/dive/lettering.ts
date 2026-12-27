import type { DiveConfig } from './config'
import { lerpTable } from './math'

// The words in the sky, drawn on a canvas that becomes a texture: the title of a scene, or a sheet of names.
export type Title = NonNullable<DiveConfig['nameTexture']>
export type Marks = NonNullable<DiveConfig['marks']>

const W = 3840,
  H = 2160 // the title is drawn at the size of a 4K painting
// The title's right edge, as a fraction of the painting. The mountain's left side stands at .499 to .535 in those rows, so
// the word goes behind it with its last letter only.
const TITLE_END = 0.527
const SUB_LINE = 1.4 // line height of the subtitle, in font sizes

const context = (w: number, h: number, options?: CanvasRenderingContext2DSettings) => {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  return canvas.getContext('2d', options)!
}

// Distance in px from the pen to the ink of a letter, read from the drawn letter: Safari's actualBoundingBoxLeft is 0 for a
// letter that starts to the right of the pen.
function bearing(font: string, letter: string, px: number) {
  const x = context(240, 280, { willReadFrequently: true })
  x.font = font.replace(/[\d.]+px/, '200px')
  x.fillText(letter, 20, 220)
  const { data } = x.getImageData(0, 0, 240, 280)
  for (let i = 0; i < 240; i++)
    for (let j = 0; j < 280; j++) if (data[(j * 240 + i) * 4 + 3] > 127) return ((i - 20) / 200) * px
  return 0
}

const splitFont = (font: string) => {
  const [weight, ...family] = font.split(' ')
  return (px: number) => `${weight} ${px}px ${family.join(' ')}`
}

// how much of the painting's height the title's texture covers, from the top: the baseline, the descenders, the subtitle
export const titleBand = ({ baseline, cap, sub }: Title) =>
  baseline + cap * (0.3 + (sub ? sub.gap + sub.cap * 1.5 : 0))

// The title and its subtitle in one picture, so that they always move, blur and fade as one. A wide view has one line. A
// portrait view has one word per line in the sky left of the peak, and wraps the subtitle there. Both only ever shrink the
// words, until the last one ends inside the mountain.
// crop: the painting's x at the view's left edge. visible: the part of the painting's width in view.
export async function drawTitle(title: Title, crop: number, visible: number, tall: boolean) {
  const { sub } = title
  const nameFont = splitFont(title.font),
    subFont = splitFont(sub?.font ?? title.font)
  await Promise.all([document.fonts.load(nameFont(200)), sub && document.fonts.load(subFont(200))])

  const portrait = tall ? title.portrait : undefined
  const x = context(W, 1)
  const setName = (px: number) => {
    x.font = nameFont(px)
    x.letterSpacing = `${-0.01 * px}px`
  }
  const setSub = (px: number) => {
    x.font = subFont(px)
    x.letterSpacing = '0px'
  }

  const cap = (portrait ?? title).cap * H
  setName(100)
  const fullSize = (100 * cap) / x.measureText('H').actualBoundingBoxAscent
  setName(fullSize)
  const lines = portrait ? title.text.split(' ') : [title.text],
    last = lines[lines.length - 1]
  const left = (portrait ? crop + portrait.x * visible : title.x + crop) * W
  const base = (portrait ?? title).baseline * H
  const roomAt = (row: number) => (portrait ? lerpTable(portrait.peak, row / H) : TITLE_END) * W - left
  // the portrait slope is steep and the top of the last letter clears it, so 60% of that letter can go behind it
  const hidden = portrait ? 0.6 * x.measureText(last.slice(-1)).width : 0
  const k = Math.min(1, (roomAt(base) + hidden) / x.measureText(last).width)
  const size = fullSize * k,
    lineGap = portrait ? portrait.lineGap * cap * k : 0

  let subSize = 0,
    subBase = 0
  const subLines: string[] = []
  if (sub) {
    setSub(100)
    subSize = (100 * cap * k * sub.cap) / x.measureText('H').actualBoundingBoxAscent
    setSub(subSize)
    subBase = base + cap * k * (sub.gap + sub.cap)
    let line = ''
    for (const word of sub.text.split(' ')) {
      const longer = line ? `${line} ${word}` : word
      const row = subBase + subLines.length * SUB_LINE * subSize
      if (portrait && line && x.measureText(longer).width > roomAt(row)) {
        subLines.push(line)
        line = word
      } else line = longer
    }
    subLines.push(line)
  }

  const band = portrait
    ? (subBase + (subLines.length - 1) * SUB_LINE * subSize + 0.4 * subSize) / H
    : titleBand(title)
  x.canvas.height = Math.round(H * band) // this also resets the context
  // each line starts with its ink, not with the pen: E and P have different side bearings
  setName(size)
  x.fillStyle = title.color
  lines.forEach((line, i) =>
    x.fillText(line, left - bearing(x.font, line[0], size), base - (lines.length - 1 - i) * lineGap),
  )
  if (sub) {
    setSub(subSize)
    x.fillStyle = sub.color
    subLines.forEach((line, i) =>
      x.fillText(line, left - bearing(x.font, line[0], subSize), subBase + i * SUB_LINE * subSize),
    )
  }
  return { canvas: x.canvas, band }
}

// the rows of the sky that the names use, from the top of the highest to the bottom of the lowest
export const stripOf = ({ words }: Marks): [number, number] => [
  Math.min(...words.map(w => w.baseline - w.cap * 1.5)),
  Math.max(...words.map(w => w.baseline + w.cap * 0.55)) + 0.03,
]

// One cell for each name, in rows of four, so the texture never gets too wide.
export async function drawNames(marks: Marks, [top, bottom]: [number, number], aspect: number) {
  await Promise.all(marks.fonts.map(font => document.fonts.load(font)))
  const { words } = marks
  const cellWidth = 1024,
    span = marks.gap * marks.pan, // the width of a cell, as a fraction of the painting's
    height = cellWidth / span / aspect, // the painting's height, in the cell's px
    cellHeight = Math.round((bottom - top) * height)
  const cols = Math.min(4, words.length),
    rows = Math.ceil(words.length / cols)
  const sheet = context(cols * cellWidth, rows * cellHeight)
  words.forEach((word, i) => {
    // on a canvas of its own, because a name cuts holes for its light
    const one = context(cellWidth, cellHeight)
    word.paint(one, word.cap * height, cellWidth / 2, (word.baseline - top) * height)
    sheet.drawImage(one.canvas, (i % cols) * cellWidth, Math.floor(i / cols) * cellHeight)
  })
  return { canvas: sheet.canvas, span, cols, rows }
}
