import { useEffect, useEffectEvent, useRef } from 'react'
import { smooth } from '../dive/math'
import { bindFullScreenTriangle, createProgram, FULL_SCREEN_VERTEX, uniformsOf } from '../gl'
import { PASS, type Feed } from './shared'

// The live background of the monitor's cover: a field of characters, purple to cyan. The canvas has the size of the viewport,
// so a character is as sharp far away as it is up close, and only the part inside the glass is drawn. Two passes: the
// first one works out how bright each character is, one pixel per character, and the second one draws them from a sheet.
const RAMP = ' .,:;irs23xftCL5SGAEXPhHM#9&@' // dark to bright
const CELL = [10, 13] // px
const SHARP = 4 // the sheet's characters are this much larger
const INTERVAL = 30 // ms: the field drifts slowly, so 30 frames per second show all of it

const LIT_FRAG = `#version 300 es
precision highp float; uniform float uTime; uniform vec4 uGlass; out vec4 o;   // uGlass: centre + half size, in cells
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 x){ vec2 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a*noise(p); p = p*2.03 + 7.3; a *= .5; } return s; }
void main(){
  vec2 cell = floor(gl_FragCoord.xy), q = cell * vec2(0.11, 0.14); float t = uTime;   // features ≈ 9 cells: two across the glass at rest
  vec2 w = vec2(fbm(q + t*0.05), fbm(q + vec2(5.2, 1.3) - t*0.035));
  float n = fbm(q + 1.7*w + vec2(t*0.02, -t*0.012));
  float d = length((cell + 0.5 - uGlass.xy) / uGlass.zw);
  float far = 1. - smoothstep(8., 24., uGlass.z);   // a small glass shows one or two features: enough of them must be lit
  float L = clamp((n - mix(0.37, 0.27, far)) * 3.0, 0., 1.) * (0.65 + 0.35 * smoothstep(0.1, 0.9, d));   // the centre is calmer
  float fl = hash(cell + floor(t*5.) * 0.37);
  if (fl > 0.965) L = clamp(L + (fl - 0.965) * 12., 0., 1.);   // sparse flicker
  o = vec4(L, step(0.997, hash(cell * 1.7 + floor(t*2.) * 3.1)), 0., 1.); }`
const GLYPH_FRAG = `#version 300 es
precision highp float; uniform sampler2D uLit, uAtlas; uniform vec2 uCell, uCells; uniform vec4 uRect; uniform float uN; out vec4 o;   // uRect: glass bbox, device px, bottom-up
void main(){
  vec2 c = gl_FragCoord.xy / uCell, cell = floor(c), ic = fract(c);
  vec2 lit = texture(uLit, (cell + 0.5) / uCells).rg; float L = lit.x;
  float g = texture(uAtlas, vec2((floor(L * (uN - 1.) + 0.5) + ic.x) / uN, 1. - ic.y)).r;
  float h = smoothstep(0., .8, L);   // the mids already lean cyan
  vec3 col = h < .5 ? mix(vec3(.357, .169, .839), vec3(.69, .42, 1.), h * 2.) : mix(vec3(.69, .42, 1.), vec3(.118, .988, 1.), h * 2. - 1.);   // #5b2bd6 → #b06bff → #1efcff
  col *= 0.85 + 0.45 * L; if (lit.y > .5) col = vec3(1.);
  vec3 ground = vec3(.02, .024, .059);
  vec2 f = clamp((gl_FragCoord.xy - uRect.xy) / (uRect.zw - uRect.xy), 0., 1.);   // in the glass, y up
  float veil = mix(.3, mix(.85, .55, f.y), 1. - smoothstep(.72, 1., f.x));      // .55→.85 under the type column, lighter past it
  o = vec4(mix(mix(ground, col, g), ground, veil), 1.); }`

type Box = [number, number, number, number] // left, top, right, bottom, in px

// one row of characters, drawn again when the font has arrived
function createSheet(gl: WebGL2RenderingContext) {
  const [width, height] = CELL.map(v => v * SHARP)
  const canvas = document.createElement('canvas')
  canvas.width = width * RAMP.length
  canvas.height = height
  const texture = gl.createTexture()!
  const draw = () => {
    const x = canvas.getContext('2d')!
    x.clearRect(0, 0, canvas.width, height)
    x.fillStyle = '#fff'
    x.font = `500 ${height * 0.86}px "JetBrains Mono", monospace`
    x.textAlign = 'center'
    x.textBaseline = 'middle'
    for (const [i, character] of [...RAMP].entries()) x.fillText(character, (i + 0.5) * width, height * 0.54)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }
  draw()
  document.fonts.load('500 40px "JetBrains Mono"').then(draw, () => {})
  return texture
}

function createRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false })
  if (!gl) return null
  const dpr = Math.min(devicePixelRatio || 1, 2)
  const [cellWidth, cellHeight] = CELL.map(v => v * dpr)
  const light = createProgram(gl, FULL_SCREEN_VERTEX, LIT_FRAG),
    glyphs = createProgram(gl, FULL_SCREEN_VERTEX, GLYPH_FRAG),
    u = {
      ...uniformsOf(gl, light, ['uTime', 'uGlass']),
      ...uniformsOf(gl, glyphs, ['uLit', 'uAtlas', 'uCell', 'uCells', 'uN', 'uRect']),
    }
  bindFullScreenTriangle(gl)
  const sheet = createSheet(gl),
    cells = gl.createTexture()!,
    framebuffer = gl.createFramebuffer()!
  gl.bindTexture(gl.TEXTURE_2D, cells)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, cells, 0)
  gl.useProgram(glyphs)
  gl.uniform1i(u.uLit, 0)
  gl.uniform1i(u.uAtlas, 1)
  gl.uniform1f(u.uN, RAMP.length)
  gl.uniform2f(u.uCell, cellWidth, cellHeight)
  let columns = 0,
    rows = 0

  return {
    // its own box: the slot can be laid out larger than the viewport
    resize() {
      canvas.width = (canvas.clientWidth || innerWidth) * dpr
      canvas.height = (canvas.clientHeight || innerHeight) * dpr
      columns = Math.ceil(canvas.width / cellWidth)
      rows = Math.ceil(canvas.height / cellHeight)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, cells)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, columns, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    },
    draw(seconds: number, [x0, y0, x1, y1]: Box) {
      const left = x0 * dpr,
        right = x1 * dpr,
        bottom = canvas.height - y1 * dpr, // GL counts from the bottom
        top = canvas.height - y0 * dpr
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
      gl.viewport(0, 0, columns, rows)
      gl.disable(gl.SCISSOR_TEST)
      gl.useProgram(light)
      gl.uniform1f(u.uTime, seconds)
      gl.uniform4f(
        u.uGlass,
        (left + right) / 2 / cellWidth,
        (bottom + top) / 2 / cellHeight,
        Math.max((right - left) / 2 / cellWidth, 1),
        Math.max((top - bottom) / 2 / cellHeight, 1),
      )
      gl.drawArrays(gl.TRIANGLES, 0, 3)

      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(left - 2, bottom - 2, right - left + 4, top - bottom + 4)
      gl.useProgram(glyphs)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, sheet)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, cells)
      gl.uniform2f(u.uCells, columns, rows)
      gl.uniform4f(u.uRect, left, bottom, right, top)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
  }
}

export function AsciiField({ onFrame, on }: { onFrame: Feed; on: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const isOn = useEffectEvent(() => on)
  useEffect(() => {
    const canvas = ref.current!
    const renderer = createRenderer(canvas)
    if (!renderer) return // the pane under it is opaque
    let box: Box = [0, 0, 0, 0]
    let passed = 0 // 0..1: how far the camera is through the pane
    let lastDraw = 0
    let raf = 0
    const draw = (now: number) => {
      lastDraw = now
      renderer.draw(now / 1000, box)
    }
    const isSeen = () => isOn() && passed < 1 && box[2] > box[0] && box[3] > box[1]
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      if (now - lastDraw >= INTERVAL && isSeen()) draw(now)
    }

    // One small picture now: the GPU builds a program at its first use, and that must not be when the screen switches on.
    renderer.resize()
    renderer.draw(10, [0, 0, 20, 20])
    raf = requestAnimationFrame(loop)

    // The slot also changes its size, around its middle, when the scene arrives. The glass has not moved on the screen then,
    // and the scene's next frame can be some time away. So the box moves with the slot, and the new canvas is drawn at once.
    let size = [canvas.clientWidth, canvas.clientHeight]
    const observer = new ResizeObserver(() => {
      const next = [canvas.clientWidth, canvas.clientHeight]
      const dx = (next[0] - size[0]) / 2,
        dy = (next[1] - size[1]) / 2
      size = next
      if (box[2] > 0) box = [box[0] + dx, box[1] + dy, box[2] + dx, box[3] + dy]
      renderer.resize()
      if (isSeen()) draw(performance.now())
    })
    observer.observe(canvas)

    const stop = onFrame(({ p, at: [x, y], box: [left, top, right, bottom] }) => {
      box = [left + x, top + y, right + x, bottom + y]
      passed = smooth(PASS[0], PASS[1], p)
      canvas.style.opacity = String(1 - passed)
      canvas.style.filter = passed > 0 ? `blur(${14 * passed}px)` : ''
    })
    return () => {
      cancelAnimationFrame(raf)
      observer.disconnect()
      stop()
    }
  }, [onFrame])
  return <canvas ref={ref} className="field" />
}
