import type { DiveEngine } from './dive/DiveEngine'
import { REDUCED } from './reduced'

// The warp of the opening. The page switches on like an old tube (index.html: the bars and the line); behind them the scene bulges
// like the tube's glass, tears a little, and springs flat. It is one small shader over one picture: the live scene itself, taken in
// the moment the page opens, so there is nothing to change over to. At the end it fades into the scene below it.
const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uPic; uniform float uW, uT; in vec2 v; out vec4 o;
vec3 at(vec2 c, float w) {
  float k = max(w, 0.);
  c.x += k * k * .05 * sin(c.y * 7. + uT * 38.);                  // the picture has not found its hold yet
  c *= (1. + .55 * w * dot(c, c)) / (1. + 1.1 * w);              // the bulge: large in the middle, pressed together at the rim
  c.y /= 1. + 1.1 * k;                                           // pulled open from the line
  return texture(uPic, c * vec2(.5, -.5) + .5).rgb;
}
void main() {
  float s = .10 * max(uW, 0.);                                   // red and blue bend a little differently
  o = vec4(at(v, uW + s).r, at(v, uW).g, at(v, uW - s).b, 1.) * (1. + .5 * max(uW, 0.));
}`
const VERT = `#version 300 es
in vec2 p; out vec2 v; void main() { v = p; gl_Position = vec4(p, 0., 1.); }`
const MS = 600
const bend = (t: number) => (t >= 1 ? 0 : Math.exp(-5 * t) * Math.cos(6.5 * t) * (1 - t * t * t)) // a spring, once past flat and back

// the scene as it stands: the painting, the desert on its monitor, and the hint
function take(meadow: DiveEngine, desert: DiveEngine | null, stage: HTMLElement) {
  const [W, H] = meadow.size,
    k = Math.min(devicePixelRatio || 1, 2),
    c = document.createElement('canvas'),
    x = c.getContext('2d')!
  c.width = Math.round(W * k)
  c.height = Math.round(H * k)
  x.scale(k, k)
  x.drawImage(meadow.still(), 0, 0, W, H)
  if (desert) {
    // small and nearly square-on: three corners place it, the fourth is cut
    const q = meadow.projectQuad('monitor'),
      [a, b, , d] = q,
      pic = desert.still()
    x.save()
    x.beginPath()
    q.forEach(([u, v], i) => (i ? x.lineTo(u, v) : x.moveTo(u, v)))
    x.clip()
    x.transform(b[0] - a[0], b[1] - a[1], d[0] - a[0], d[1] - a[1], a[0], a[1])
    x.drawImage(pic, 0, 0, 1, 1.02)
    x.restore()
  }
  const hint = stage.querySelector<HTMLElement>('.hint')
  if (hint) {
    const s = getComputedStyle(hint),
      r = hint.getBoundingClientRect(),
      o = stage.getBoundingClientRect(),
      l = r.left - o.left,
      t = r.top - o.top
    x.fillStyle = s.backgroundColor
    x.beginPath()
    x.roundRect(l, t, r.width, r.height, r.height / 2)
    x.fill()
    x.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`
    x.fillStyle = s.color
    x.textAlign = 'center'
    x.fillText(hint.textContent!, l + r.width / 2, t + r.height / 2 + 0.3135 * parseFloat(s.fontSize))
  }
  return c
}

// Opens the page. Both engines are up; everything here happens behind the closed bars.
export async function opening(meadow: DiveEngine, desert: DiveEngine | null) {
  const beat = () => new Promise(res => requestAnimationFrame(res))
  await Promise.race([
    Promise.all(['800', '500'].map(w => document.fonts.load(`${w} 20px "Heebo"`))),
    new Promise(res => setTimeout(res, 1500)),
  ]).catch(() => {})
  await beat()
  await beat() // the scene has been drawn and laid out once
  const go = REDUCED ? null : warp(meadow, desert)
  if (go) await beat()
  window.page.start()
  go?.()
}
function warp(meadow: DiveEngine, desert: DiveEngine | null) {
  const stage = document.querySelector<HTMLElement>('#root .stage:not(.desert)')
  try {
    const pic = take(meadow, desert, stage!),
      c = document.createElement('canvas')
    c.width = pic.width
    c.height = pic.height
    const gl = c.getContext('webgl2', { alpha: false, antialias: false })
    if (!gl) return null
    const prog = gl.createProgram()!
    for (const [type, src] of [
      [gl.VERTEX_SHADER, VERT],
      [gl.FRAGMENT_SHADER, FRAG],
    ] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      gl.attachShader(prog, s)
    }
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null
    gl.useProgram(prog)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const p = gl.getAttribLocation(prog, 'p')
    gl.enableVertexAttribArray(p)
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pic)
    pic.width = pic.height = 0
    for (const [k, v] of [
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    ])
      gl.texParameteri(gl.TEXTURE_2D, k, v)
    const uW = gl.getUniformLocation(prog, 'uW'),
      uT = gl.getUniformLocation(prog, 'uT')
    const draw = (t: number) => {
      gl.viewport(0, 0, c.width, c.height)
      gl.uniform1f(uW, bend(t))
      gl.uniform1f(uT, t)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    draw(0)
    c.style.opacity = '1'
    c.className = 'warp'
    stage!.append(c)
    return () => {
      const t0 = performance.now() + 80 // the line of light comes first
      const step = (now: number) => {
        const t = Math.max(0, (now - t0) / MS)
        draw(Math.min(t, 1))
        c.style.opacity = String(
          meadow.progress > 0 ? Math.max(0, +c.style.opacity - 0.2) : Math.min(1, (1 - t) / 0.2),
        ) // a quick finger has the scene at once
        if (t < 1) requestAnimationFrame(step)
        else {
          c.remove()
          gl.getExtension('WEBGL_lose_context')?.loseContext()
        }
      }
      requestAnimationFrame(step)
    }
  } catch {
    return null
  }
}
