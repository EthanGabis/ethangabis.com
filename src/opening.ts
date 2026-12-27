import type { DiveEngine } from './dive/DiveEngine'
import { bindFullScreenTriangle, createProgram, FULL_SCREEN_VERTEX, uniformsOf } from './gl'
import { REDUCED } from './reduced'

// The warp of the opening. The page switches on like an old tube (index.html: the bars and the line); behind them the scene bulges
// like the tube's glass, tears a little, and springs flat. It is one small shader over one picture: the live scene itself, taken in
// the moment the page opens, so there is nothing to change over to. At the end it fades into the scene below it.
const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uPic; uniform float uW, uT; out vec4 o;
vec3 at(vec2 c, float w) {
  float k = max(w, 0.);
  c.x += k * k * .05 * sin(c.y * 7. + uT * 38.);                  // the picture has not found its hold yet
  c *= (1. + .55 * w * dot(c, c)) / (1. + 1.1 * w);              // the bulge: large in the middle, pressed together at the rim
  c.y /= 1. + 1.1 * k;                                           // pulled open from the line
  return texture(uPic, c * vec2(.5, -.5) + .5).rgb;
}
void main() {
  vec2 v = gl_FragCoord.xy / vec2(textureSize(uPic, 0)) * 2. - 1.;
  float s = .10 * max(uW, 0.);                                   // red and blue bend a little differently
  o = vec4(at(v, uW + s).r, at(v, uW).g, at(v, uW - s).b, 1.) * (1. + .5 * max(uW, 0.));
}`
const MS = 600
const LINE = 80 // ms: the line of light comes first
// a spring: once past flat, and back
const bend = (t: number) => (t >= 1 ? 0 : Math.exp(-5 * t) * Math.cos(6.5 * t) * (1 - t * t * t))

// the scene as it stands: the painting, the desert on its monitor, and the hint
function take(meadow: DiveEngine, desert: DiveEngine | null, stage: HTMLElement) {
  const [width, height] = meadow.size
  const scale = Math.min(devicePixelRatio || 1, 2)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const x = canvas.getContext('2d')!
  x.scale(scale, scale)
  x.drawImage(meadow.still(), 0, 0, width, height)
  if (desert) drawOnGlass(x, desert.still(), meadow.projectQuad('monitor'))
  const hint = stage.querySelector<HTMLElement>('.hint')
  if (hint) drawHint(x, hint, stage)
  return canvas
}
// The glass is small and nearly square to the viewer: three corners place the picture, and the fourth is cut.
function drawOnGlass(x: CanvasRenderingContext2D, picture: HTMLCanvasElement, quad: number[][]) {
  const [a, b, , d] = quad
  x.save()
  x.beginPath()
  for (const [px, py] of quad) x.lineTo(px, py)
  x.clip()
  x.transform(b[0] - a[0], b[1] - a[1], d[0] - a[0], d[1] - a[1], a[0], a[1])
  x.drawImage(picture, 0, 0, 1, 1.02)
  x.restore()
}
function drawHint(x: CanvasRenderingContext2D, hint: HTMLElement, stage: HTMLElement) {
  const style = getComputedStyle(hint)
  const box = hint.getBoundingClientRect(),
    origin = stage.getBoundingClientRect()
  const left = box.left - origin.left,
    top = box.top - origin.top
  x.fillStyle = style.backgroundColor
  x.beginPath()
  x.roundRect(left, top, box.width, box.height, box.height / 2)
  x.fill()
  x.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  x.fillStyle = style.color
  x.textAlign = 'center'
  const baseline = 0.3135 * parseFloat(style.fontSize) // below the middle of the line
  x.fillText(hint.textContent!, left + box.width / 2, top + box.height / 2 + baseline)
}

// Prepares the warp, and returns the function that runs it.
function warp(meadow: DiveEngine, desert: DiveEngine | null) {
  const stage = document.querySelector<HTMLElement>('.stage:not(.desert)')!
  const picture = take(meadow, desert, stage)
  const canvas = document.createElement('canvas')
  canvas.className = 'warp'
  canvas.width = picture.width
  canvas.height = picture.height
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false })
  if (!gl) return null
  const program = createProgram(gl, FULL_SCREEN_VERTEX, FRAG),
    { uW, uT } = uniformsOf(gl, program, ['uW', 'uT'])
  gl.useProgram(program)
  bindFullScreenTriangle(gl)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  picture.width = picture.height = 0 // frees its memory now
  const draw = (t: number) => {
    gl.uniform1f(uW, bend(t))
    gl.uniform1f(uT, t)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  draw(0)
  let opacity = 1
  canvas.style.opacity = '1'
  stage.append(canvas)

  return () => {
    const start = performance.now() + LINE
    const step = (now: number) => {
      const t = Math.max(0, (now - start) / MS)
      draw(Math.min(t, 1))
      // a quick finger has the scene at once
      opacity = meadow.progress > 0 ? Math.max(0, opacity - 0.2) : Math.min(1, (1 - t) / 0.2)
      canvas.style.opacity = String(opacity)
      if (t < 1) return requestAnimationFrame(step)
      canvas.remove()
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
    requestAnimationFrame(step)
  }
}

const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))
const after = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

// Opens the page. Both engines are up, and everything here happens behind the closed bars.
export async function opening(meadow: DiveEngine, desert: DiveEngine | null) {
  const fonts = ['800', '500'].map(weight => document.fonts.load(`${weight} 20px "Heebo"`))
  await Promise.race([Promise.allSettled(fonts), after(1500)])
  await nextFrame()
  await nextFrame() // the scene has been drawn and laid out once
  let run: ReturnType<typeof warp> = null
  try {
    if (!REDUCED) run = warp(meadow, desert)
  } catch (error) {
    console.warn('the page opens without the warp:', error)
  }
  if (run) await nextFrame()
  window.page.start()
  run?.()
}
