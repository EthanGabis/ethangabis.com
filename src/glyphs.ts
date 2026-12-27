// The characters of Engram's monitor, dark to bright.
export const RAMP = ' .,:;irs23xftCL5SGAEXPhHM#9&@'

// all of them in one row, white, each in the middle of a cell
export function paintGlyphs(width: number, height: number, canvas = document.createElement('canvas')) {
  canvas.width = width * RAMP.length // this also clears the canvas
  canvas.height = height
  const x = canvas.getContext('2d')!
  x.fillStyle = '#fff'
  x.font = `500 ${height * 0.86}px "JetBrains Mono", monospace`
  x.textAlign = 'center'
  x.textBaseline = 'middle'
  for (const [i, character] of [...RAMP].entries()) x.fillText(character, (i + 0.5) * width, height * 0.54)
  return canvas
}
