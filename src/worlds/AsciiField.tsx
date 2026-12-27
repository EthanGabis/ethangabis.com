import { useEffect, useRef } from 'react'
import { smooth } from '../dive/math'
import { PASS, type Feed } from './shared'

// The monitor cover's background: a live purple→cyan character field on its pane. A viewport-sized WebGL2 canvas in the
// slot (so the slot's clip gives it the glass, and its cells are screen-space: crisp at any zoom), drawn only inside the
// glass's bounding box. Two passes: a cell-resolution pre-pass (domain-warped fbm → luminance, vignetted so the centre is
// calm, sparse flicker, rare white sparks), then a glyph pass sampling a JetBrains Mono atlas per screen cell. The veil
// under the type (.55→.85 of the ground, top→bottom of the glass) is in the glyph pass so it follows the glass at every p.
const RAMP = ' .,:;irs23xftCL5SGAEXPhHM#9&@',
  CELL = [10, 13] // css px per cell
const VERT = `#version 300 es
in vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`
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

const compile = (gl: WebGL2RenderingContext, frag: string) => {
  const p = gl.createProgram()!
  for (const [type, src] of [
    [gl.VERTEX_SHADER, VERT],
    [gl.FRAGMENT_SHADER, frag],
  ] as const) {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    gl.attachShader(p, s)
  }
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error('[field]', gl.getProgramInfoLog(p))
  return p
}
// one row of RAMP glyphs, atlas cells 4× the css cell, redrawn once the face is in
function atlas(gl: WebGL2RenderingContext) {
  const S = 4,
    c = document.createElement('canvas')
  c.width = CELL[0] * S * RAMP.length
  c.height = CELL[1] * S
  const tex = gl.createTexture()!
  const draw = () => {
    const x = c.getContext('2d')!
    x.clearRect(0, 0, c.width, c.height)
    x.fillStyle = '#fff'
    x.font = `500 ${CELL[1] * S * 0.86}px "JetBrains Mono", monospace`
    x.textAlign = 'center'
    x.textBaseline = 'middle'
    for (let i = 0; i < RAMP.length; i++) x.fillText(RAMP[i], (i + 0.5) * CELL[0] * S, c.height * 0.54)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }
  draw()
  document.fonts
    .load(`500 40px "JetBrains Mono"`)
    .then(draw)
    .catch(() => {})
  return tex
}

export function AsciiField({ onFrame, on }: { onFrame: Feed; on: boolean }) {
  const live = useRef(on)
  live.current = on
  const cv = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = cv.current!,
      gl = c.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false })
    if (!gl) return // the opaque pane is the fallback
    const dpr = Math.min(devicePixelRatio || 1, 2),
      cw = CELL[0] * dpr,
      ch = CELL[1] * dpr
    const lit = compile(gl, LIT_FRAG),
      glyph = compile(gl, GLYPH_FRAG),
      U = (p: WebGLProgram, n: string) => gl.getUniformLocation(p, n)
    const vb = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, vb)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    for (const p of [lit, glyph]) {
      const a = gl.getAttribLocation(p, 'aPos')
      gl.enableVertexAttribArray(a)
      gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0)
    }
    const rt = gl.createTexture()!,
      fb = gl.createFramebuffer()!,
      at = atlas(gl)
    gl.bindTexture(gl.TEXTURE_2D, rt)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, rt, 0)
    let cx = 0,
      cy = 0,
      box = [0, 0, 0, 0],
      k = 0,
      raf = 0
    const fit = () => {
      c.width = (c.clientWidth || innerWidth) * dpr
      c.height = (c.clientHeight || innerHeight) * dpr
      cx = Math.ceil(c.width / cw)
      cy = Math.ceil(c.height / ch) // its own box: the slot may be laid out larger than the viewport
      gl.bindTexture(gl.TEXTURE_2D, rt)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cx, cy, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    }
    fit()
    let lastDraw = 0,
      warm = false
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw)
      const [x0, y0, x1, y1] = box
      if ((!live.current && warm) || k >= 1 || x1 <= x0 || y1 <= y0) return
      if (now - lastDraw < 30) return // the field drifts slowly: 30 fps shows all of it
      lastDraw = now
      const t = now / 1000,
        R = [x0 * dpr, c.height - y1 * dpr, x1 * dpr, c.height - y0 * dpr] // device px, bottom-up
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
      gl.viewport(0, 0, cx, cy)
      gl.disable(gl.SCISSOR_TEST)
      gl.useProgram(lit)
      gl.uniform1f(U(lit, 'uTime'), t)
      gl.uniform4f(
        U(lit, 'uGlass'),
        (R[0] + R[2]) / 2 / cw,
        (R[1] + R[3]) / 2 / ch,
        Math.max((R[2] - R[0]) / 2 / cw, 1),
        Math.max((R[3] - R[1]) / 2 / ch, 1),
      )
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(0, 0, c.width, c.height)
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(R[0] - 2, R[1] - 2, R[2] - R[0] + 4, R[3] - R[1] + 4)
      gl.useProgram(glyph)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, rt)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, at)
      gl.uniform1i(U(glyph, 'uLit'), 0)
      gl.uniform1i(U(glyph, 'uAtlas'), 1)
      gl.uniform2f(U(glyph, 'uCell'), cw, ch)
      gl.uniform2f(U(glyph, 'uCells'), cx, cy)
      gl.uniform1f(U(glyph, 'uN'), RAMP.length)
      gl.uniform4f(U(glyph, 'uRect'), R[0], R[1], R[2], R[3])
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    // one small picture now: the GPU builds a program at its first use, and that must not be when the screen switches on
    box = [0, 0, 20, 20]
    draw(1e4)
    cancelAnimationFrame(raf)
    box = [0, 0, 0, 0]
    lastDraw = 0
    warm = true
    raf = requestAnimationFrame(draw)
    // the slot changes its size, around its centre, when the scene arrives, not only with the window. The glass has not moved on the
    // screen, and the next frame of the scene may be some time away: the box moves with the slot, and is drawn before it is shown.
    let was = [c.clientWidth, c.clientHeight]
    const ro = new ResizeObserver(() => {
      const w = c.clientWidth,
        h = c.clientHeight,
        dx = (w - was[0]) / 2,
        dy = (h - was[1]) / 2
      was = [w, h]
      if (box[2] > 0) box = [box[0] + dx, box[1] + dy, box[2] + dx, box[3] + dy]
      fit()
      lastDraw = 0
      cancelAnimationFrame(raf)
      draw(performance.now())
    })
    ro.observe(c)
    if (import.meta.env.DEV)
      (window as any).__field = (now: number) => {
        draw(now)
        cancelAnimationFrame(raf)
      } // one frame by hand (timing, hidden tabs)
    const off = onFrame(f => {
      // the glass bbox in viewport px; fades + blurs away with the pane through the pass
      box = [f.box[0] + f.at[0], f.box[1] + f.at[1], f.box[2] + f.at[0], f.box[3] + f.at[1]]
      k = smooth(PASS[0], PASS[1], f.p)
      c.style.opacity = String(1 - k)
      c.style.filter = k > 0 ? `blur(${14 * k}px)` : ''
    })
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      off()
    } // the context stays (a re-run reuses it; the screen never unmounts)
  }, [onFrame])
  return <canvas ref={cv} className="field" />
}
