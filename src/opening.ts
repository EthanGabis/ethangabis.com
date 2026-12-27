import { REDUCED } from './reduced'

// The warp of the opening. The page switches on like an old tube (index.html: the bars and the line); behind them the first
// picture, with the name and the hint, bulges like the tube's glass, tears a little, and springs flat. It is one small shader over
// one texture, painted from the first picture's own layout, so its last frame is that picture. Without WebGL the CSS stretch in
// index.html stands in.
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
const bend = (t: number) => t >= 1 ? 0 : Math.exp(-5 * t) * Math.cos(6.5 * t) * (1 - t * t * t)   // a spring, once past flat and back

// the first picture as it stands on the page, without the transforms of the opening
async function paint(first: HTMLElement, dpr: number) {
  const img = first.querySelector('img')!, sky = first.querySelector('div')!, peak = new Image()
  peak.crossOrigin = 'anonymous'; peak.src = '/assets/first/peak.webp'
  await Promise.all([img.decode(), peak.decode(), document.fonts.load('800 20px "Heebo"'), document.fonts.load('500 20px "Heebo"')])
  const W = first.offsetWidth, H = first.offsetHeight
  const sheet = () => { const c = document.createElement('canvas'); c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); const x = c.getContext('2d')!; x.scale(dpr, dpr); return x }
  const x = sheet(), iw = img.naturalWidth, ih = img.naturalHeight
  const k = Math.max(img.offsetHeight / ih, getComputedStyle(img).objectFit === 'cover' ? img.offsetWidth / iw : 0), top = img.offsetTop + (img.offsetHeight - ih * k) / 2
  x.fillStyle = '#009fe8'; x.fillRect(0, 0, W, H); x.drawImage(img, (W - iw * k) / 2, top, iw * k, ih * k)
  const n = sheet(), write = (el: HTMLElement, x0: number, y0: number, to: CanvasRenderingContext2D) => {
    const s = getComputedStyle(el), px = parseFloat(s.fontSize), lh = parseFloat(s.lineHeight), br = el.querySelector('br')
    to.font = `${s.fontWeight} ${px}px "Heebo"`; to.letterSpacing = s.letterSpacing === 'normal' ? '0px' : s.letterSpacing; to.fillStyle = s.color
    const lines = br && getComputedStyle(br).display !== 'none' ? [br.previousSibling!.textContent!, br.nextSibling!.textContent!] : [el.textContent!]
    lines.forEach((l, i) => to.fillText(l.trim(), x0, y0 + i * lh + lh / 2 + 0.3135 * px))   // Heebo: the baseline is .3135 em below a line's middle
  }
  for (const el of sky.children) { const s = getComputedStyle(el); write(el as HTMLElement, sky.offsetLeft + parseFloat(s.left), sky.offsetTop + parseFloat(s.top), n) }
  n.globalCompositeOperation = 'destination-in'; n.drawImage(peak, sky.offsetLeft, sky.offsetTop, sky.offsetWidth, sky.offsetHeight)
  x.drawImage(n.canvas, 0, 0, W, H)
  const hint = [...first.querySelectorAll<HTMLElement>('span')].find(s => s.offsetWidth)
  if (hint) { const s = getComputedStyle(hint), w = hint.offsetWidth, h = hint.offsetHeight, l = (W - w) / 2; x.fillStyle = s.backgroundColor; x.beginPath(); x.roundRect(l, hint.offsetTop, w, h, h / 2); x.fill(); write(hint, l + parseFloat(s.paddingLeft), hint.offsetTop + parseFloat(s.paddingTop), x) }
  return x.canvas
}

// makes everything ready, and gives back what starts it
export async function opening(): Promise<() => void> {
  const first = document.getElementById('first'), none = () => {}
  if (REDUCED || !first) return none
  try {
    const pic = await paint(first, Math.min(devicePixelRatio || 1, 2)), c = document.createElement('canvas'); c.width = pic.width; c.height = pic.height
    const gl = c.getContext('webgl2', { alpha: false, antialias: false }); if (!gl) return none
    const prog = gl.createProgram()!
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s) }
    gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return none
    gl.useProgram(prog); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const p = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pic); pic.width = pic.height = 0
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    const uW = gl.getUniformLocation(prog, 'uW'), uT = gl.getUniformLocation(prog, 'uT')
    const draw = (t: number) => { gl.viewport(0, 0, c.width, c.height); gl.uniform1f(uW, bend(t)); gl.uniform1f(uT, t); gl.drawArrays(gl.TRIANGLES, 0, 3) }
    draw(0); c.className = 'warp'; first.append(c); document.documentElement.classList.add('warped')
    return () => {
      const t0 = performance.now() + 80   // the line of light comes first
      const step = (now: number) => {
        const t = Math.max(0, (now - t0) / MS); draw(Math.min(t, 1))
        if (t < 1) requestAnimationFrame(step); else { c.remove(); gl.getExtension('WEBGL_lose_context')?.loseContext() }
      }
      requestAnimationFrame(step)
    }
  } catch { return none }
}
