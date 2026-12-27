// The dive: a scroll-scrubbed exponential zoom into a screen in a painting. The painting is a stack of planes, back to front,
// each with its own zoom exponent and cursor parallax. Pass 1 composites them into a texture; pass 2 straightens the camera
// (a homography over p straighten.start..end), defocuses by magnification, and adds vignette and grain. A target sits on one
// plane, and its zoom, straightening and cover all use that plane's exponent.
import { BLEED } from '../bleed'
import { MOBILE } from '../mobile'
import type { DiveConfig, DiveLayer, FrameInfo, LayerKind, Quad } from './config'
import { ahead, configUrls, feather, load, picture, repaint, type Picture } from './images'
import { report } from '../report'
import {
  adj,
  area,
  basisToPoints,
  clipRect,
  easeIn,
  I3,
  lerpTable,
  mul,
  norm,
  roundQuad,
  smooth,
  warp,
  type M3,
} from './math'
import { postFrag, sceneFrag, VERT } from './shaders'

const FIT = 1.05 // at p=1 the focus quad overfills the viewport by this much
const OVERSCAN = 1.015,
  PARALLAX = 0.008,
  MAX_LAYERS = 8
// The name's right edge, as an image fraction. layer-mtn's left silhouette at the name's rows sits at x≈.499 (baseline)
// rising to .535 higher up, so ending just past it clips only the tail of the final 's' — the word meets the mountain
// instead of being swallowed by it (.60) or reappearing to its right (unbounded). Shrink-only; the subtitle scales with it.
const NAME_END = 0.527
const AMP: Partial<Record<LayerKind, number>> = { sky: 0.1, mtn: 0.25, mid: 0.55 } // default cursor parallax amplitude per kind (fraction of the front's)
const PAN_K = 13 // 1/s: the sideways glide from computer to computer (about half a second)
const SINK = 170 // ms: a name goes down in this time, and one that arrives waits as long, so that the two take turns
const RISE = 0.15 // how far below its place a name (cfg.marks) starts, behind the ground: a fraction of the painting's height
const HOLE = { px: 28, k: 0.08 } // the glass hides the painting: nothing is drawn there, up to this far inside its edge (px: past the blur's reach; k: of its size, past its round corners)
const UNIT = { lake: 1, plate: 2, det: 3, name: 4, layer0: 5 } // texture units (0 = the scene FBO)

type Target = {
  id: string
  off: boolean
  quad: Quad
  coverSize?: [number, number]
  layer: number
  straighten?: { start: number; end: number }
  radius?: number[]
  amp: number
  pk: number
  matrix: string
  clip: string
  coverMatrix: string
  paneMatrix: string
  coverSrc: M3
  coverRect: number[][]
  R: number[][]
  Rsrc: M3
  slot: [number, number]
}

export class DiveEngine {
  readonly ready: Promise<void> // every texture up
  readonly shown: Promise<void> // the backplate is up: at rest that IS the painting, so the scene can appear now
  private showed!: () => void
  private named: Promise<void> | null = null // the name's first drawing
  private gl: WebGL2RenderingContext
  private S: Record<string, WebGLUniformLocation | null> & { prog?: WebGLProgram }
  private P: Record<string, WebGLUniformLocation | null> & { prog?: WebGLProgram }
  private sceneTex: WebGLTexture
  private fbo: WebGLFramebuffer
  private texs: WebGLTexture[] = []
  private L: DiveLayer[]
  private exp: number[]
  private amp: number[]
  private pk: number[]
  private plateAt: number
  private zArr: Float32Array
  private panArr: Float32Array
  private pan = 0
  private panV = 0
  private panTo: number | null = null
  private panAt = 0
  private rise = 1
  private seen: [number, number] = [0, 1]
  private dirty = true
  private drawn: { view: number[]; seen: [number, number] } = { view: [], seen: [0, 0] }
  private clock = 0
  private clockAt = 0
  private nameAt = -1
  private nameBand = 1
  private band0 = 1
  private nameCrop = -1
  private marked = false
  private strip = [0, 1]
  private nameT = 0
  private focus: Target
  private targets: Target[]
  private imgAspect = 16 / 9
  private plateW = 3840
  private texReady = false
  private units: WebGLTexture[] = []
  private whole = false
  private planes = 0
  private det = false
  private vw = 1
  private vh = 1
  private dpr = 1
  private scale = 1
  private lnZmax = 1
  private srcRect: M3 = I3
  private over: number
  private parallax: number
  private cov = { dw: 1, dh: 1, ox: 0, oy: 0 }
  private p = 0
  private targetP = 0
  private pinned: number | null = null
  private quality = 1
  private qAt = 0
  private qTries = 0
  private qFixed = false
  private gapEma = 16.7
  private lastLoop = 0 // adaptive render scale (see adapt())
  private mipOn = true // the scene texture's filter currently expects a mip chain
  private parTarget = [0, 0]
  private par = [0, 0]
  private parUV = [0, 0]
  private zoom = 1
  private H: M3 = I3
  private active = false
  private idle = false
  private lastDraw = 0
  private raf = 0
  private disposed = false
  private cbs = new Set<(f: FrameInfo) => void>()
  private reduced: boolean
  private canvas: HTMLCanvasElement
  private cfg: DiveConfig

  constructor(canvas: HTMLCanvasElement, cfg: DiveConfig) {
    this.canvas = canvas
    this.cfg = cfg
    // first thing: the plate is on the wire before the shaders compile. It is all the scene needs to start, so on a slow line
    // the planes wait for it
    const [plate, ...rest] = configUrls(cfg)
    void ahead(plate, true).then(() => rest.forEach(u => ahead(u)))
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    })
    if (!gl) throw new Error('WebGL2 is required')
    this.gl = gl
    this.reduced = cfg.reducedMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches
    this.over = cfg.overscan ?? OVERSCAN
    this.parallax = cfg.parallax ?? PARALLAX
    this.pan = cfg.pan ?? 0
    if (cfg.layers.length > MAX_LAYERS) throw new Error(`at most ${MAX_LAYERS} planes`)
    const L = (this.L = cfg.layers),
      N = L.length
    this.exp = L.map(l => l.exponent)
    this.amp = L.map(l => l.amp ?? AMP[l.kind ?? 'plain'] ?? 1)
    this.pk = L.map(l => l.pan ?? 1)
    const mid = L.findIndex(l => l.kind === 'mid')
    this.plateAt = cfg.plateLayer ?? (mid >= 0 ? mid : N - 1)
    this.zArr = new Float32Array(N)
    this.panArr = new Float32Array(N)
    const nt = cfg.nameTexture
    if (cfg.marks) {
      this.nameAt = 1
      this.words = Array.from({ length: cfg.marks.stops }, (_, i) => ({
        cell: i,
        want: i,
        show: true,
        dip: false,
        up: 1,
        wait: 0,
      }))
      const w = cfg.marks.words
      this.strip = [
        Math.min(...w.map(w => w.baseline - w.cap * 1.5)),
        Math.max(...w.map(w => w.baseline + w.cap * 0.55)) + 0.03,
      ]
    }
    if (nt) {
      this.nameAt = Math.min(nt.behindLayerIndex, N)
      this.nameBand = this.band0 = nt.baseline + nt.cap * (0.3 + (nt.sub ? nt.sub.gap + nt.sub.cap * 1.5 : 0))
    } // baseline + descender + the subtitle block
    this.targets = cfg.targets.map(t => {
      const [w, h] = t.coverSize ?? [1, 1],
        layer = t.layer ?? N - 1
      return {
        ...t,
        off: false,
        layer,
        amp: this.amp[layer],
        pk: this.pk[layer],
        matrix: '',
        clip: 'none',
        coverMatrix: '',
        paneMatrix: '',
        coverSrc: basisToPoints([
          [0, 0],
          [w, 0],
          [w, h],
          [0, h],
        ]),
        coverRect: [],
        R: [],
        Rsrc: I3,
        slot: [1, 1],
      }
    })
    this.focus = this.targets.find(t => t.id === cfg.focusTargetId) ?? this.targets[0]

    this.S = this.program(sceneFrag(L, !!cfg.lake, !!cfg.detail, cfg.marks), [
      'uPlate',
      'uLake',
      'uName',
      'uDet',
      ...L.map((_, i) => `uL${i}`),
      ...L.flatMap((l, i) => (l.ground ? [`uG${i}`] : [])),
      'uNameA',
      'uNameBand',
      'uNameY',
      'uNameAt',
      'uNamePan',
      'uNameGrid',
      'uNameRow',
      'uNames',
      'uRes',
      'uCov',
      'uDpr',
      'uImgAspect',
      'uZ',
      'uPre',
      'uAmp',
      'uPanL',
      'uZp',
      'uAmpP',
      'uPanP',
      'uMagP',
      'uZoom',
      'uMag',
      'uFocusE',
      'uPlateE',
      'uPlanes',
      'uFocus',
      'uPar',
      'uTime',
      'uDetRect',
      'uDetW',
      'uDetScale',
      'uBezel',
      'uDof',
      'uMoon',
      'uHorizon',
      'uHole',
    ])
    this.P = this.program(postFrag(cfg.lite ? 8 : 16), [
      'uScene',
      'uRes',
      'uDpr',
      'uFpx',
      'uDof',
      'uTime',
      'uFade',
      'uHinv',
      'uHole',
    ])
    const vbo = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)

    this.sceneTex = this.texture(0, true, null)
    this.fbo = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.sceneTex, 0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    for (let u = 1; u < UNIT.layer0 + N; u++) {
      this.texture(u, true)
      if (u === UNIT.plate || L[u - UNIT.layer0]?.mirror)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT)
      if (cfg.wide && (u === UNIT.plate || L[u - UNIT.layer0]?.mirror))
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT)
    }
    gl.useProgram(this.S.prog!)
    gl.uniform1i(this.S.uLake, UNIT.lake)
    gl.uniform1i(this.S.uPlate, UNIT.plate)
    gl.uniform1i(this.S.uDet, UNIT.det)
    gl.uniform1i(this.S.uName, UNIT.name)
    L.forEach((l, i) => {
      gl.uniform1i(this.S[`uL${i}`], UNIT.layer0 + i)
      if (l.ground) gl.uniform4f(this.S[`uG${i}`], ...l.ground)
    })
    gl.uniform4f(this.S.uDetRect, 0, 0, 1, 1)
    gl.uniform1f(this.S.uDetScale, 1)
    gl.uniform1f(this.S.uDetW, 0)
    gl.uniform1i(this.S.uNameAt, this.nameAt)
    gl.uniform1f(this.S.uNameBand, this.nameBand)
    {
      const bx = this.focus.quad.map(c => c[0]),
        by = this.focus.quad.map(c => c[1]) // bezel ≈ glass + ~40 px sides/top, ~65 px chin
      gl.uniform4f(
        this.S.uBezel,
        Math.min(...bx) - 0.01,
        Math.min(...by) - 0.012,
        Math.max(...bx) + 0.01,
        Math.max(...by) + 0.03,
      )
    }
    gl.uniform1fv(
      this.S.uPre,
      L.map(l => l.preScale ?? 1),
    )
    gl.uniform1fv(this.S.uAmp, this.amp)
    const moon = L.find(l => l.moon)?.moon
    gl.uniform3f(this.S.uMoon, moon?.cx ?? 0, moon?.cy ?? 0, moon?.r ?? 0)
    gl.uniform1f(this.S.uHorizon, cfg.horizon ?? 1)
    gl.useProgram(this.P.prog!)
    gl.uniform1i(this.P.uScene, 0)

    const NONE = new Uint8Array(4)
    for (const u of [UNIT.det, UNIT.name, ...L.map((_, i) => UNIT.layer0 + i)])
      this.upload(u, NONE, gl.RGBA, 1, 1)
    this.upload(UNIT.lake, new Uint8Array(1), gl.RED, 1, 1)
    this.resize()
    this.shown = new Promise(res => {
      this.showed = res
    })
    this.ready = this.loadAll()
  }

  /* ---------------------------------------------------------------- GL helpers */
  private compile(type: number, src: string) {
    const gl = this.gl,
      s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      throw new Error(gl.getShaderInfoLog(s) || (gl.isContextLost() ? 'WebGL context lost' : 'shader'))
    return s
  }
  private program(frag: string, uniforms: string[]) {
    const gl = this.gl,
      p = gl.createProgram()!
    gl.attachShader(p, this.compile(gl.VERTEX_SHADER, VERT))
    gl.attachShader(p, this.compile(gl.FRAGMENT_SHADER, frag))
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link')
    const U: Record<string, WebGLUniformLocation | null> & { prog?: WebGLProgram } = { prog: p }
    for (const n of uniforms) U[n] = gl.getUniformLocation(p, n)
    return U
  }
  private texture(
    unit: number,
    mip: boolean,
    aniso = mip && this.gl.getExtension('EXT_texture_filter_anisotropic'),
  ) {
    const gl = this.gl,
      t = gl.createTexture()!
    this.texs.push(t)
    this.units[unit] = t
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    if (mip && aniso)
      gl.texParameterf(
        gl.TEXTURE_2D,
        aniso.TEXTURE_MAX_ANISOTROPY_EXT,
        Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)),
      )
    return t
  }
  private upload(unit: number, src: TexImageSource | Uint8Array, fmt: number, w = 0, h = 0) {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, fmt === gl.RGBA)
    const ifmt = fmt === gl.RGBA ? gl.RGBA8 : fmt === gl.RGB ? gl.RGB8 : gl.R8
    if (src instanceof Uint8Array) gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, gl.UNSIGNED_BYTE, src)
    else gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, fmt, gl.UNSIGNED_BYTE, src)
    gl.generateMipmap(gl.TEXTURE_2D)
  }

  /* ---------------------------------------------------------------- assets */
  // A 4K texImage2D is ~30 MB and blocks the main thread, so the uploads are streamed instead of done in one batch:
  // the backplate first (at rest it is the whole painting, so the scene can already be shown), then the planes, then the
  // decorations — a frame apart, so the page never freezes. Hidden tabs skip the waiting: no one is watching, and rAF is paused.
  private breathe() {
    return document.visibilityState === 'visible'
      ? new Promise<void>(res => requestAnimationFrame(() => res()))
      : Promise.resolve()
  }
  // The planes show together or not at all. Until every one is up, and for good if one never comes, the plate stands alone:
  // it is the same painting, flat. A mix of the two would show the plate's own figures next to the planes'.
  private async loadAll() {
    const { cfg, gl } = this
    const plate = await picture(cfg.backplate ?? cfg.layers[0].url)
    if (this.disposed) return
    const [w, h] =
      plate instanceof HTMLImageElement
        ? [plate.naturalWidth, plate.naturalHeight]
        : [plate.width, plate.height]
    this.imgAspect = w / h
    this.plateW = w
    if (!(await this.put(UNIT.plate, cfg.backplate ?? cfg.layers[0].url, gl.RGB, plate)))
      console.warn('the plate is empty')
    if (this.disposed) return
    // the figures belong to the first picture: the plate is the empty scene
    let whole = true
    const figures = this.L.findIndex(l => l.stamps)
    if (figures >= 0) {
      whole = await this.put(UNIT.layer0 + figures, this.L[figures].url, gl.RGBA)
      if (this.disposed) return
    }
    this.texReady = true
    this.resize()
    await this.named
    if (this.disposed) return
    this.showed() // ...the scene is live from here; everything below only sharpens it

    const planes = [...this.L.entries()].filter(([i]) => i !== figures)
    let coming = picture(planes[0][1].url) // one ahead: the next picture is decoded, off this thread, while this one goes up
    for (const [n, [i, l]] of planes.entries()) {
      const pic = await coming,
        next = planes[n + 1]?.[1]
      if (this.disposed) return
      if (next) {
        coming = picture(next.url)
        coming.catch(() => {})
      }
      await this.breathe()
      whole = (await this.put(UNIT.layer0 + i, l.url, gl.RGBA, pic)) && whole
      if (this.disposed) return
    }
    await this.breathe()
    if (cfg.lake) {
      const lake = await load(cfg.lake)
      if (this.disposed) return
      this.upload(UNIT.lake, feather(lake), gl.RED)
    }
    if (cfg.detail && (await this.put(UNIT.det, cfg.detail.url, gl.RGBA).catch(() => false))) {
      if (this.disposed) return
      gl.useProgram(this.S.prog!)
      gl.uniform4f(this.S.uDetRect, ...cfg.detail.rect)
      gl.uniform1f(this.S.uDetScale, cfg.detail.sourceScale)
      this.det = true
    }
    if (this.disposed) return
    const err = gl.getError()
    if (err) console.error('GL error after upload:', err)
    this.whole = whole
    report({ done: this.L[0].url, whole, err })
    this.resize()
    this.wake()
  }
  // one picture into its texture. On a phone the texture is looked at afterwards, and an empty one is painted again another way.
  private async put(unit: number, url: string, fmt: number, src?: Picture) {
    const t0 = performance.now(),
      pic = src ?? (await picture(url))
    if (this.disposed) return false
    this.upload(unit, pic, fmt)
    const kind = pic.constructor.name
    const first = MOBILE ? this.look(unit, pic.width, pic.height) : 255
    let alpha = first
    if ('close' in pic) pic.close()
    if (!alpha) {
      const c = await repaint(url)
      if (this.disposed) return false
      this.upload(unit, c, fmt)
      alpha = this.look(unit, c.width, c.height)
      c.width = c.height = 0
    }
    report({ url, kind, first, alpha, ms: Math.round(performance.now() - t0) })
    return alpha > 0
  }
  // the largest alpha in the texture's smallest mips: 0 is an empty texture
  private look(unit: number, w: number, h: number) {
    const gl = this.gl,
      level = Math.floor(Math.log2(Math.max(w, h))) - 2,
      lw = Math.max(1, w >> level),
      lh = Math.max(1, h >> level),
      px = new Uint8Array(lw * lh * 4)
    const f = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, f)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.units[unit], level)
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
    if (ok) gl.readPixels(0, 0, lw, lh, gl.RGBA, gl.UNSIGNED_BYTE, px)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.deleteFramebuffer(f)
    if (unit === UNIT.plate) return ok && px.some((v, i) => i % 4 < 3 && v > 0) ? 255 : 0 // no alpha of its own: any colour will do
    return ok ? px.reduce((m, v, i) => (i % 4 === 3 ? Math.max(m, v) : m), 0) : 0
  }
  // hero name at 4K-frame scale (top band only), premultiplied + mipmapped like the planes. The subtitle is drawn into the
  // SAME canvas, directly below the name and left-aligned to it, so the pair is one texture with one transform: identical
  // parallax, zoom, DoF blur, fade curve and occlusion by the mountain. Below 16:9 the cover crop eats the image's side
  // margins, so the block shifts right by the cropped fraction (its first letters never leave the viewport) and shrinks
  // only enough to keep NAME_KEEP of the name left of the peak — clearing the peak entirely is never the goal.
  // Portrait (nameTexture.portrait): one word per line at x of the visible width, shrunk so the last line's tail ends inside
  // the peak's measured silhouette at its own baseline; the subtitle wraps to the sky wedge left of the peak.
  private nameCropNow() {
    return Math.max(0, (1 - (this.vw * this.over) / this.cov.dw) / 2) + (this.panTo ?? this.pan)
  } // the visible left edge, image x
  private relayoutName() {
    if (this.cfg.marks) {
      if (!this.marked) {
        this.marked = true
        this.named = this.renderMarks(this.cfg.marks)
      }
      return
    }
    const n = this.cfg.nameTexture
    if (n && this.nameCropNow() !== this.nameCrop) {
      clearTimeout(this.nameT)
      if (this.nameCrop < 0) this.named = this.renderName(n)
      else this.nameT = setTimeout(() => this.renderName(n), 150)
    }
  } // first render now, re-layouts debounced
  private async renderMarks(m: NonNullable<DiveConfig['marks']>) {
    await Promise.all(m.fonts.map(f => document.fonts.load(f)))
    if (this.disposed) return
    // one cell for each name, in rows of four: as many names as there are projects, and never a texture that is too wide
    const [y0, y1] = this.strip,
      cw = 1024,
      cell = m.gap * m.pan,
      F = cw / cell,
      H = F / this.imgAspect,
      ch = Math.round((y1 - y0) * H),
      cols = Math.min(4, m.words.length),
      rows = Math.ceil(m.words.length / cols)
    const c = document.createElement('canvas')
    c.width = cols * cw
    c.height = rows * ch
    const x = c.getContext('2d')!
    for (const [i, w] of m.words.entries()) {
      x.save()
      x.translate((i % cols) * cw, Math.floor(i / cols) * ch)
      x.beginPath()
      x.rect(0, 0, cw, ch)
      x.clip()
      const one = document.createElement('canvas')
      one.width = cw
      one.height = ch // painted alone: a name cuts holes for its light
      w.paint(one.getContext('2d')!, w.cap * H, cw / 2, (w.baseline - y0) * H)
      x.drawImage(one, 0, 0)
      x.restore()
    }
    const gl = this.gl
    gl.useProgram(this.S.prog!)
    gl.uniform4f(this.S.uNameGrid, m.words[0].x - cell / 2, cell, cols, rows)
    gl.uniform2f(this.S.uNameRow, y0, 1 / (y1 - y0))
    this.upload(UNIT.name, c, this.gl.RGBA)
    this.dirty = true
    this.seen = [0, 1]
    this.wake()
  }
  // Every name can go down behind the ground and come up again: when its stop leaves or arrives (showNames), and to change to
  // another word of the sheet (setName). It can change its mind on the way.
  private words: { cell: number; want: number; show: boolean; dip: boolean; up: number; wait: number }[] = []
  private wordsAt = 0
  private moveWords(now: boolean) {
    if (now)
      for (const w of this.words) {
        w.cell = w.want
        w.dip = false
        w.up = w.show ? 1 : 0
      }
    this.dirty = true
    this.wordsAt = performance.now()
    this.wake()
  }
  setName(stop: number, cell: number, now = this.reduced) {
    // the word it already has: it only goes down and comes up
    const w = this.words[stop]
    if (!w) return
    if (w.want === cell && !now) w.dip = w.up === 1
    else w.want = cell
    this.moveWords(now)
  }
  showNames(on: (stop: number) => boolean, now = this.reduced) {
    this.words.forEach((w, i) => {
      const show = on(i)
      if (show && !w.show) w.wait = SINK
      w.show = show
    })
    this.moveWords(now)
  }
  private turnNames(now: number) {
    // true while one of them moves
    const dt = Math.min(Math.max(now - this.wordsAt, 0), 50)
    this.wordsAt = now
    let moves = false
    for (const w of this.words) {
      if (w.up > 0 && (!w.show || w.dip || w.cell !== w.want)) {
        w.up = Math.max(0, w.up - dt / SINK)
        w.wait = 0
        moves = true
      } else if (w.show && w.up < 1) {
        if (w.wait > 0) w.wait -= dt
        else w.up = Math.min(1, w.up + dt / 380)
        moves = true
      }
      if (!w.up) {
        w.cell = w.want
        w.dip = false
      }
    }
    return moves
  }
  // px from the pen to the ink of a line's first letter, read from the drawn letter: Safari's actualBoundingBoxLeft is 0 for any
  // letter that starts to the right of the pen
  private bearing(font: string, letter: string, px: number) {
    const c = document.createElement('canvas'),
      x = c.getContext('2d', { willReadFrequently: true })!
    c.width = 240
    c.height = 280
    x.font = font.replace(/[\d.]+px/, '200px')
    x.fillText(letter, 20, 220)
    const d = x.getImageData(0, 0, 240, 280).data
    for (let i = 0; i < 240; i++)
      for (let j = 0; j < 280; j++) if (d[(j * 240 + i) * 4 + 3] > 127) return ((i - 20) / 200) * px
    return 0
  }
  private async renderName(n: NonNullable<DiveConfig['nameTexture']>) {
    const crop = (this.nameCrop = this.nameCropNow())
    const [weight, ...fam] = n.font.split(' ')
    const family = fam.join(' ')
    const [sw, ...sfam] = (n.sub?.font ?? n.font).split(' ')
    const sFamily = sfam.join(' ')
    await Promise.all([
      document.fonts.load(`${weight} 200px ${family}`),
      n.sub ? document.fonts.load(`${sw} 200px ${sFamily}`) : null,
    ])
    if (this.disposed) return
    const P = n.portrait && this.vw < this.vh ? n.portrait : null
    const c = document.createElement('canvas')
    c.width = 3840
    const x = c.getContext('2d')!,
      capPx = (P ? P.cap : n.cap) * 2160
    const font = (px: number) => {
      x.font = `${weight} ${px}px ${family}`
      x.letterSpacing = `${-0.01 * px}px`
    }
    font(100)
    const em = (100 * capPx) / x.measureText('H').actualBoundingBoxAscent // the font size whose cap height is the cap of the frame
    font(em)
    const lines = P ? n.text.split(' ') : [n.text],
      last = lines[lines.length - 1]
    const x0 = (P ? crop + (P.x * this.vw * this.over) / this.cov.dw : n.x + crop) * c.width
    const wedge = (row: number) => (P ? lerpTable(P.peak, row / 2160) : NAME_END) * c.width - x0 // px from x0 to the peak at this row
    // shrink only, so the tail ends inside the peak: NAME_END hides ~40% of the final letter at the desktop baseline; the
    // portrait slope is steeper (the letter's top clears it), so 60% there
    const k = Math.min(
      1,
      (wedge(P ? P.baseline * 2160 : 0) + (P ? 0.6 * x.measureText(last.slice(-1)).width : 0)) /
        x.measureText(last).width,
    )
    const base = (P ? P.baseline : n.baseline) * 2160,
      gap = P ? P.lineGap * capPx * k : 0
    // the subtitle: below the name, same left ink edge; sub.gap is name baseline -> sub cap top, sub.cap is its cap height. On
    // portrait it word-wraps to the wedge, each line at its own row.
    let sem = 0,
      subBase = 0
    const sub: string[] = []
    if (n.sub) {
      x.letterSpacing = '0px'
      x.font = `${sw} 100px ${sFamily}`
      sem = (100 * capPx * k * n.sub.cap) / x.measureText('H').actualBoundingBoxAscent
      x.font = `${sw} ${sem}px ${sFamily}`
      subBase = base + capPx * k * (n.sub.gap + n.sub.cap)
      let line = ''
      for (const w of n.sub.text.split(' ')) {
        const t = line ? `${line} ${w}` : w
        if (P && line && x.measureText(t).width > wedge(subBase + sub.length * 1.4 * sem)) {
          sub.push(line)
          line = w
        } else line = t
      }
      sub.push(line)
    }
    this.nameBand = P ? (subBase + (sub.length - 1) * 1.4 * sem + 0.4 * sem) / 2160 : this.band0
    c.height = Math.round(2160 * this.nameBand) // (resets the context state)
    x.textBaseline = 'alphabetic'
    font(em * k)
    x.fillStyle = n.color
    // Every line is aligned by its INK edge, not the pen origin: 'E' and 'P' carry different left side bearings, so drawing
    // both at x0 leaves the subtitle visibly inset. Pull each back by its own bearing.
    lines.forEach((l, i) =>
      x.fillText(l, x0 - this.bearing(x.font, l[0], em * k), base - (lines.length - 1 - i) * gap),
    )
    if (n.sub) {
      x.letterSpacing = '0px'
      x.font = `${sw} ${sem}px ${sFamily}`
      x.fillStyle = n.sub.color
      sub.forEach((l, i) => x.fillText(l, x0 - this.bearing(x.font, l[0], sem), subBase + i * 1.4 * sem))
    }
    this.upload(UNIT.name, c, this.gl.RGBA)
    this.gl.useProgram(this.S.prog!)
    this.gl.uniform1f(this.S.uNameBand, this.nameBand)
    this.wake()
  }
  private centroid(q: Quad): [number, number] {
    return q.reduce((a, c) => [a[0] + c[0] / 4, a[1] + c[1] / 4], [0, 0]) as [number, number]
  }

  /* ---------------------------------------------------------------- layout */
  // The scene is laid out at its canvas's own box: the viewport for a root scene, the slot's size for one nested on a glass.
  resize(scale = this.scale) {
    const { gl, canvas } = this
    this.scale = scale
    this.vw = canvas.clientWidth || innerWidth
    this.vh = canvas.clientHeight || innerHeight
    this.dpr = Math.min(devicePixelRatio || 1, 2) * scale * this.quality
    canvas.width = Math.round(this.vw * this.dpr)
    canvas.height = Math.round(this.vh * this.dpr)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, canvas.width, canvas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    this.mipOn = false // a fresh buffer has no mips yet
    const cov = this.cov
    // the composition belongs to the part between a phone browser's bars; the painting also goes on behind them
    // A scene still nested on another's glass has a layout of the glass's own shape, wider or taller than the screen. It is composed for
    // the screen in the middle of that, and goes on around it, so it has the same size as the moment it becomes the screen.
    const more = Math.max(0, this.vh - BLEED.top - BLEED.bottom - innerHeight) / 2,
      top = BLEED.top + more,
      bottom = BLEED.bottom + more
    const vis = this.vh - top - bottom,
      box = vis + (this.cfg.cover === 'all' ? bottom : 0)
    cov.dh = MOBILE
      ? Math.max(this.vw / this.imgAspect, box * this.over)
      : Math.max(Math.min(this.vw, innerWidth) / this.imgAspect, box) * this.over
    cov.dw = cov.dh * this.imgAspect
    cov.ox = (this.vw - cov.dw) / 2
    cov.oy = top + (box - cov.dh) / 2 - (this.cfg.lift ?? 0) * cov.dh
    const Q = this.focus.quad
    const qw = ((Q[1][0] - Q[0][0] + Q[2][0] - Q[3][0]) / 2) * cov.dw
    const qh = ((Q[3][1] - Q[0][1] + Q[2][1] - Q[1][1]) / 2) * cov.dh
    this.lnZmax = Math.log(Math.max((FIT * this.vw) / qw, (FIT * this.vh) / qh)) / this.exp[this.focus.layer] // the focus fills the viewport on its own plane
    this.srcRect = basisToPoints([
      [0, 0],
      [this.vw, 0],
      [this.vw, this.vh],
      [0, this.vh],
    ])
    const portrait = this.vw < this.vh
    for (const t of this.targets) {
      // where the glass straightens to: a rect of the glass's OWN aspect covering the viewport (its sides, or its top and bottom,
      // overflow — you dive into the middle of the screen), so nothing is ever squeezed. A glass with a page and a cover in landscape:
      // the viewport itself (the page is not mapped onto the glass, and the cover keeps its own shape).
      const q = t.quad,
        gw = ((q[1][0] - q[0][0] + q[2][0] - q[3][0]) / 2) * cov.dw,
        gh = ((q[3][1] - q[0][1] + q[2][1] - q[1][1]) / 2) * cov.dh
      const own = portrait || !t.coverSize
      const w = own ? Math.max(this.vw, (this.vh * gw) / gh) : this.vw,
        h = own ? (w * gh) / gw : this.vh,
        x0 = (this.vw - w) / 2,
        y0 = (this.vh - h) / 2
      t.R = [
        [x0, y0],
        [x0 + w, y0],
        [x0 + w, y0 + h],
        [x0, y0 + h],
      ]
      t.Rsrc = basisToPoints([
        [0, 0],
        [w, 0],
        [w, h],
        [0, h],
      ])
      if (t.coverSize) {
        // where the cover's type box straightens to: the largest centered rect of its own aspect INSIDE the viewport (readable)
        const [cw, ch] = t.coverSize,
          k = Math.min(this.vw / cw, vis / ch),
          cx0 = (this.vw - cw * k) / 2,
          cy0 = top + (vis - ch * k) / 2
        t.coverRect = [
          [cx0, cy0],
          [cx0 + cw * k, cy0],
          [cx0 + cw * k, cy0 + ch * k],
          [cx0, cy0 + ch * k],
        ]
      }
    }
    this.relayoutName()
    // Setting canvas.width ALWAYS clears the drawing buffer — even to the same value — so a resize must repaint here and
    // now, not on the next frame: a scene that is not animating (a nested one parked on another's glass) has no next frame,
    // and would sit black until something else woke it.
    this.dirty = true
    this.seen = [0, 1]
    if (this.texReady) this.frame(performance.now())
    this.wake()
  }
  // image fraction -> viewport px on a plane zoomed by `zoom` about the focus, shifted by the plane's cursor parallax and pan
  private project(f: number[], zoom: number, parUV: number[], pan = 0) {
    const { cov } = this,
      F = this.centroid(this.focus.quad)
    const fx = cov.ox + F[0] * cov.dw,
      fy = cov.oy + F[1] * cov.dh
    return [
      fx + (cov.ox + f[0] * cov.dw - fx) * zoom - (parUV[0] + pan) * cov.dw,
      fy + (cov.oy + f[1] * cov.dh - fy) * zoom - parUV[1] * cov.dh,
    ]
  }
  private projectPts(t: Target, pts: number[][], zoom: number, parUV: number[]) {
    const z = Math.pow(zoom, this.exp[t.layer])
    return pts.map(c => this.project(c, z, [parUV[0] * t.amp, parUV[1] * t.amp], this.pan * t.pk))
  }
  private projectTarget(t: Target, zoom: number, parUV: number[]) {
    return this.projectPts(t, t.quad, zoom, parUV)
  }
  private matrix3d(dst: number[][], src = this.srcRect) {
    const m = mul(basisToPoints(dst), adj(src)),
      h = m.map(x => x / m[8])
    return `matrix3d(${h[0]},${h[3]},0,${h[6]},${h[1]},${h[4]},0,${h[7]},0,0,1,0,${h[2]},${h[5]},0,1)`
  }

  // where the cover's type sits: on the glass, then on its centred rect as the camera straightens. On a portrait screen the
  // glass grows past the screen's width, so the type stops growing at its final size: it never swells and shrinks back.
  // While it grows, a glass can pass the window's edge; its type stays inside.
  private coverQuad(t: Target, quad: number[][], s: number) {
    const w = (q: number[][]) => Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1])
    const k = Math.min(1, w(t.coverRect) / w(quad)),
      cx = quad.reduce((a, q) => a + q[0] / 4, 0),
      cy = quad.reduce((a, q) => a + q[1] / 4, 0)
    const xs = quad.map(q => cx + (q[0] - cx) * k),
      l = Math.min(...xs),
      r = Math.max(...xs),
      dx = (l < 0 ? -l : r > this.vw ? Math.max(this.vw - r, -l) : 0) * smooth(0, 0.25, this.p)
    return quad.map(([, y], i) => {
      const qx = xs[i] + dx,
        qy = cy + (y - cy) * k
      return [qx + (t.coverRect[i][0] - qx) * s, qy + (t.coverRect[i][1] - qy) * s]
    })
  }

  /* ---------------------------------------------------------------- API */
  get progress() {
    return this.p
  }
  get size(): [number, number] {
    return [this.vw, this.vh]
  } // the scene's layout box (a root scene: the viewport)
  get targetId() {
    return this.focus.id
  }
  get renderScale() {
    return this.quality
  }
  get isReady() {
    return this.texReady
  }
  setProgress(target: number) {
    const t = Math.min(Math.max(target, 0), 1)
    if (t !== this.targetP) {
      this.targetP = t
      this.wake()
    }
  }
  pin(p: number | null) {
    this.pinned = p
    if (p != null) this.targetP = p
    this.wake()
  }
  setTarget(id: string) {
    const t = this.targets.find(t => t.id === id)
    if (!t || t === this.focus) return
    this.focus = t
    this.resize()
  }
  setPointer(x: number, y: number) {
    this.parTarget[0] = x
    this.parTarget[1] = y
    if (this.p < 0.9 || this.targetP < 0.9) this.wake()
  } // past .9 the parallax has faded out
  // slide the crop sideways: the frame's centre shows image x = 0.5 + v (on a plane with pan 1). The zoom is about the focus,
  // so the pan fades with 1/zoom and the dive lands on the target exactly as without it. `glide`: a critically damped spring
  // from where the crop is now, at the speed it has now, or at `v0` (per second), the finger's own.
  get coverWidth() {
    return this.cov.dw
  } // px: a pan of 1
  get panNow() {
    return this.pan
  }
  setPan(v: number, glide = false, v0 = this.panV) {
    if (!glide || this.reduced) {
      this.pan = v
      this.panV = 0
      this.panTo = null
    } else {
      if (this.panTo == null) this.panAt = performance.now()
      this.panTo = v
      this.panV = v0
    }
    this.relayoutName()
    this.wake()
  }
  // A scene nested on another's glass, moved by the zoom around it: how far its names have come up (0..1), where its crop
  // is, and which part of its width can be seen (0..1). It draws that part only, or, for the names alone, their strip of sky.
  approach(rise: number, pan: number, seen: [number, number]) {
    if (rise === this.rise && pan === this.pan) return
    if (pan !== this.pan) {
      this.pan = pan
      this.panV = 0
      this.panTo = null
      this.dirty = true
    }
    this.rise = rise
    this.seen = seen
    this.wake()
  }
  onFrame(cb: (f: FrameInfo) => void) {
    this.cbs.add(cb)
    return () => {
      this.cbs.delete(cb)
    }
  }
  getOverlayMatrix(id: string) {
    return this.targets.find(t => t.id === id)?.matrix ?? ''
  }
  getOverlaySlot(id: string) {
    return this.targets.find(t => t.id === id)?.slot ?? [this.vw, this.vh]
  } // map mode: the slot's layout size (the focus straightens onto its R-sized slot, then IS the viewport)
  getOverlayClip(id: string) {
    return this.targets.find(t => t.id === id)?.clip ?? 'none'
  } // reveal mode: the glass as a viewport-px polygon
  getCoverMatrix(id: string) {
    return this.targets.find(t => t.id === id)?.coverMatrix ?? ''
  } // coverSize box -> the glass (the focus: -> its pillarboxed rect as it straightens)
  getPaneMatrix(id: string) {
    return this.targets.find(t => t.id === id)?.paneMatrix ?? ''
  } // coverSize box -> the whole glass quad at every p (the focus: -> the viewport); for the frosted pane, which may stretch
  // image fraction -> viewport px for a plane with this zoom exponent, through the camera-straightening H
  projectPoint(fx: number, fy: number, exponent = 1) {
    const i = this.exp.indexOf(exponent),
      pk = this.pk[i] ?? 1,
      amp = this.amp[i] ?? 1
    return warp(
      this.H,
      this.project(
        [fx, fy],
        Math.pow(this.zoom, exponent),
        [this.parUV[0] * amp, this.parUV[1] * amp],
        this.pan * pk,
      ),
    )
  }
  isOff(id: string) {
    return this.targets.find(t => t.id === id)?.off ?? true
  } // wholly outside the picture
  projectQuad(id: string) {
    const t = this.targets.find(t => t.id === id)!
    return this.projectTarget(t, this.zoom, this.parUV).map(q => warp(this.H, q))
  }
  start() {
    this.active = true
    this.wake()
  }
  stop() {
    this.active = false
  }
  dispose() {
    // frees GL objects but keeps the context alive: a remount (HMR) reuses the same canvas
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.raf = 0
    this.cbs.clear()
    clearTimeout(this.nameT)
    const gl = this.gl
    for (const t of this.texs) gl.deleteTexture(t)
    gl.deleteFramebuffer(this.fbo)
    gl.deleteProgram(this.S.prog!)
    gl.deleteProgram(this.P.prog!)
  }

  /* ---------------------------------------------------------------- frame loop */
  // An inactive engine (embedded, or parked at p=1) renders only until it settles — cursor moves and resizes wake it
  wake() {
    this.idle = false
    if (!this.raf && !this.disposed) {
      this.raf = requestAnimationFrame(this.loop)
    }
  }
  // Adaptive resolution: rAF is paced at the display's rate, so a gap that stays above ~21 ms means we are not keeping up.
  // Two steps down (0.8, then 0.65 of the device's pixels), no more than one change per 1.5 s so a single hitch never starts an
  // oscillation. The scene is photographic and grained, so the step down reads as softness, not pixels. A vsynced display never
  // shows how much room is left, so the way back up is a try: at rest, after 5 s of full frame rate, and at most twice.
  private adapt(now: number) {
    const gap = now - this.lastLoop
    this.lastLoop = now
    // a hidden tab's frames are throttled to a crawl: that is the browser resting, not the GPU struggling
    if (!this.active || gap <= 0 || gap > 200 || document.visibilityState !== 'visible') {
      this.gapEma = 16.7
      this.qAt = now
      return
    }
    this.gapEma += (Math.min(gap, 34) - this.gapEma) * 0.04 // slow and capped: a page that loads behind a cover blocks a few frames, and that must not soften the painting
    if (!this.qAt) this.qAt = now
    if (now - this.qAt < 1500) return
    const q = this.quality
    if (MOBILE) {
      // A phone changes its sharpness only at rest, never in the middle of a dive. And when fewer pixels do not make it
      // faster, the phone itself holds the frame rate down (Low Power Mode: 30 a second), so it gets them all back for good.
      if (this.qFixed || this.targetP !== this.p || (this.p > 0 && this.p < 1)) return
      if (q < 1 && this.gapEma > 28) {
        this.qFixed = true
        this.quality = 1
        this.resize()
        return
      }
      if (q === 1 && this.gapEma > 21) {
        this.quality = 0.8
        this.qAt = now
        this.gapEma = 16.7
        this.resize()
      }
      return
    }
    const up = q < 1 && this.idle && this.gapEma < 17.5 && now - this.qAt > 5000 && this.qTries < 2
    const next = this.gapEma > 21 ? (q === 1 ? 0.8 : 0.65) : up ? (q === 0.65 ? 0.8 : 1) : q
    if (next !== q) {
      if (next > q) this.qTries++
      this.quality = next
      this.qAt = now
      this.gapEma = 16.7
      this.resize()
    }
  }
  private loop = (now: number) => {
    this.raf = 0
    this.adapt(now)
    // Nothing moves but the scene's own weather (water, stars): 30 frames a second are enough for that. On a cover (p > .7)
    // the glass hides nearly all of it, so the picture holds still until the next input.
    const wait = !this.idle ? 0 : this.p > 0.7 ? Infinity : 30
    if (now - this.lastDraw >= wait) {
      this.lastDraw = now
      this.idle = true
      this.idle = this.frame(now) && this.idle
    }
    if (this.active || !this.idle) this.raf = requestAnimationFrame(this.loop)
  }
  // the glass, drawn in on every side; a point when it is too small to matter
  private hole(q: number[][], px: number) {
    const c = q.reduce((a, v) => [a[0] + v[0] / 4, a[1] + v[1] / 4], [0, 0]),
      w =
        Math.min(
          ...[0, 1, 2, 3].map(i => Math.hypot(q[i][0] - q[(i + 1) % 4][0], q[i][1] - q[(i + 1) % 4][1])),
        ) / 2
    const k = Math.max(0, 1 - px / w - (this.focus.radius ? HOLE.k : 0))
    return new Float32Array(q.flatMap(v => [c[0] + (v[0] - c[0]) * k, c[1] + (v[1] - c[1]) * k]))
  }
  // the picture as it is now, drawn again so that it can be read in this same task
  still() {
    this.dirty = true
    this.frame(performance.now())
    return this.canvas
  }
  private frame(now: number): boolean {
    const { gl, canvas, cfg, cov, vw, vh } = this
    const p = (this.p = this.pinned ?? this.targetP) // no smoothing here: src/scroll.ts owns the motion, and a second filter is only delay
    const lnZ = easeIn(p) * this.lnZmax,
      zoom = (this.zoom = Math.exp(lnZ))
    if (this.panTo != null) {
      // the exact solution of the spring, as in src/scroll.ts
      const dt = Math.min(Math.max((now - this.panAt) / 1000, 0), 0.05),
        x = this.pan - this.panTo,
        c = this.panV + PAN_K * x,
        e = Math.exp(-PAN_K * dt)
      this.panAt = now
      this.pan = this.panTo + (x + c * dt) * e
      this.panV = (this.panV - PAN_K * c * dt) * e
      if (Math.abs(this.pan - this.panTo) < 1e-4 && Math.abs(this.panV) < 2e-3) {
        this.pan = this.panTo
        this.panV = 0
        this.panTo = null
      }
    }

    const par = this.par,
      parTarget = this.parTarget
    par[0] += (parTarget[0] - par[0]) * 0.06
    par[1] += (parTarget[1] - par[1]) * 0.06
    const pk = this.parallax * (1 - smooth(0.3, 0.9, p))
    const parUV = (this.parUV = this.reduced ? [0, 0] : [par[0] * pk, par[1] * pk])

    const dof = this.reduced ? 0 : smooth(0.15, 0.8, p)
    const fade = smooth(0.93, 1.0, p)
    const nameA = 1 - smooth(0.45, 0.8, p)
    const z = (i: number) => Math.pow(zoom, this.exp[i])
    if (this.active) this.clock += Math.min(now - this.clockAt, 100) / 1000 // a nested scene's own weather stands still
    this.clockAt = now
    const time = this.reduced ? 0 : this.clock

    const st = this.focus.straighten ?? cfg.straighten,
      s = smooth(st.start, st.end, p)
    const quad = this.projectTarget(this.focus, zoom, parUV)
    const rect = [
        [0, 0],
        [vw, 0],
        [vw, vh],
        [0, vh],
      ],
      R = this.focus.R
    const T = quad.map((q, i) => [q[0] + (R[i][0] - q[0]) * s, q[1] + (R[i][1] - q[1]) * s])
    const H = (this.H = s > 0 ? norm(mul(basisToPoints(T), adj(basisToPoints(quad)))) : I3)
    const Hinv = s > 0 ? norm(mul(basisToPoints(quad), adj(basisToPoints(T)))) : I3
    const F = this.centroid(this.focus.quad),
      fpx = this.project(
        F,
        z(this.focus.layer),
        [parUV[0] * this.focus.amp, parUV[1] * this.focus.amp],
        this.pan * this.focus.pk,
      )

    if (this.texReady && fade >= 1) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.clearColor(0, 0, 0, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
    } else if (this.texReady) {
      const S = this.S,
        P = this.P
      gl.useProgram(S.prog!)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo)
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(S.uRes, vw, vh)
      gl.uniform4f(S.uCov, cov.ox, cov.oy, cov.dw, cov.dh)
      gl.uniform1f(S.uDpr, this.dpr)
      gl.uniform1f(S.uImgAspect, this.imgAspect)
      const mag = ((cfg.dofMagnification * cov.dw) / this.plateW) * smooth(0.15, 0.3, p)
      for (let i = 0; i < this.zArr.length; i++) {
        this.zArr[i] = z(i)
        this.panArr[i] = this.pan * (this.pk[i] ?? 1)
      }
      // the planes take over from the plate only at rest, where the two are the same picture
      if (this.whole && !this.planes && (p < 0.01 || p > 0.99)) this.planes = 1
      const at = this.planes ? this.plateAt : this.focus.layer // a plate that stands alone goes with the glass, so the dive still lands
      gl.uniform1f(S.uPlanes, this.planes)
      gl.uniform1f(S.uPlateE, this.exp[at])
      gl.uniform1fv(S.uZ, this.zArr)
      gl.uniform1fv(S.uPanL, this.panArr)
      gl.uniform1f(S.uZoom, zoom)
      gl.uniform1f(S.uMag, mag)
      gl.uniform1f(S.uZp, z(at))
      gl.uniform1f(S.uAmpP, this.amp[at])
      gl.uniform1f(S.uPanP, this.pan * this.pk[at])
      gl.uniform1f(S.uMagP, mag * z(at))
      gl.uniform1f(S.uFocusE, this.exp[this.focus.layer])
      gl.uniform2fv(S.uHole, this.hole(quad, HOLE.px))
      gl.uniform2f(S.uFocus, F[0], F[1])
      gl.uniform2f(S.uPar, parUV[0], parUV[1])
      gl.uniform1f(S.uTime, time)
      gl.uniform1f(S.uDof, dof)
      gl.uniform1f(S.uDetW, this.det ? smooth(0.35, 0.6, p) : 0)
      gl.uniform1f(S.uNameA, nameA)
      gl.uniform1f(S.uNameY, (1 - this.rise) * RISE)
      if (cfg.marks) {
        const m = cfg.marks,
          at = new Float32Array(m.stops * 3),
          deep = (i: number) => Math.max(RISE, m.words[i].sink)
        this.words.forEach((w, i) => {
          const [dx, dy] = m.follow(i, this.pan, innerWidth / cov.dw)
          at.set(
            [
              w.cell,
              dx / (m.gap * m.pan),
              (dy + (1 - w.up) ** 3 * deep(i) + (1 - this.rise) * (deep(i) - RISE)) /
                (this.strip[1] - this.strip[0]),
            ],
            i * 3,
          )
        })
        gl.uniform1f(S.uNamePan, this.pan * m.pan)
        gl.uniform3fv(S.uNames, at)
      }
      // A nested scene keeps its last picture, and draws again only the strip of sky in which its names move. That is right only as long
      // as nothing else moved: another view (`drawn`) needs all of it, and so does a part that was out of sight until now.
      const view = [
          this.pan,
          parUV[0],
          parUV[1],
          cov.dw,
          cov.dh,
          cov.ox,
          cov.oy,
          canvas.width,
          canvas.height,
          z(0),
        ],
        had = this.drawn
      const same = !this.dirty && view.every((v, i) => v === had.view[i])
      let [l, r] = this.active || p > 0 || !cfg.marks ? [0, 1] : this.seen,
        all = !same
      if (same && (l < had.seen[0] || r > had.seen[1])) {
        all = true
        l = 0
        r = 1
      }
      if (all) this.drawn = { view, seen: [l, r] }
      if (!this.active && p === 0 && cfg.marks) {
        const x = Math.floor(l * canvas.width),
          [top, end] = all ? [0, 1] : this.strip
        const y0 = all ? 0 : Math.floor(canvas.height - (cov.oy + end * cov.dh) * this.dpr),
          y1 = all ? canvas.height : Math.ceil(canvas.height - (cov.oy + top * cov.dh) * this.dpr)
        gl.enable(gl.SCISSOR_TEST)
        gl.scissor(x, y0, Math.ceil(r * canvas.width) - x, y1 - y0)
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.disable(gl.SCISSOR_TEST)
      this.dirty = false
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      // The mip chain (a full rebuild over ~7 M px) exists only for the defocus gather, so it is built only while there IS
      // defocus — and the sampler's filter must follow, or a mip-filtered texture with no mips is INCOMPLETE and samples black.
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.sceneTex)
      const wantMip = dof > 0.002
      if (wantMip !== this.mipOn) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, wantMip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
        this.mipOn = wantMip
      }
      if (wantMip) gl.generateMipmap(gl.TEXTURE_2D)

      gl.useProgram(P.prog!)
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(P.uRes, vw, vh)
      gl.uniform1f(P.uDpr, this.dpr)
      gl.uniform2f(P.uFpx, fpx[0], fpx[1])
      gl.uniform1f(P.uDof, dof)
      gl.uniform1f(P.uTime, this.active ? now / 1000 : 0)
      gl.uniform1f(P.uFade, fade)
      gl.uniformMatrix3fv(P.uHinv, true, Hinv)
      gl.uniform2fv(P.uHole, this.hole(T, 3))
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }

    for (const t of this.targets) {
      const focus = t === this.focus,
        pts = focus ? T : this.projectTarget(t, zoom, parUV).map(q => warp(H, q))
      const off =
        !focus &&
        (pts.every(q => q[0] < -40) ||
          pts.every(q => q[0] > vw + 40) ||
          pts.every(q => q[1] < -40) ||
          pts.every(q => q[1] > vh + 40))
      if (off && t.off) continue // out of the picture, and already put away
      t.off = off
      // the focus's slot is laid out at R's size and mapped onto the straightening glass; once straight (s = 1) it is the viewport
      // itself, 1:1 — its content re-lays out to the viewport, which shows the same centre crop, so the handoff is seamless
      if (focus && s >= 1) {
        t.matrix = this.matrix3d(rect)
        t.slot = [vw, vh]
      } else {
        t.matrix = this.matrix3d(pts, focus ? t.Rsrc : this.srcRect)
        t.slot = focus ? [t.R[1][0] - t.R[0][0], t.R[3][1] - t.R[0][1]] : [vw, vh]
      }
      if (t.coverSize) {
        t.coverMatrix = this.matrix3d(focus ? this.coverQuad(t, quad, s) : pts, t.coverSrc)
        t.paneMatrix = this.matrix3d(pts, t.coverSrc)
      }
      if (focus && s >= 1) {
        t.clip = 'none'
        console.assert(
          pts.every((q, i) => Math.hypot(q[0] - R[i][0], q[1] - R[i][1]) < 0.5),
          'focus glass must equal its straightening rect at p=1',
          pts,
        )
      } else {
        const poly = t.radius
          ? this.projectPts(
              t,
              roundQuad(t.quad, t.radius, this.imgAspect, t === this.focus ? 1 - s : 1),
              zoom,
              parUV,
            ).map(q => warp(H, q))
          : pts
        const c = t === this.focus && !t.radius ? poly : clipRect(poly, vw, vh)
        t.clip =
          c.length < 3 ? 'polygon(0 0,0 0,0 0)' : `polygon(${c.map(q => `${q[0]}px ${q[1]}px`).join(',')})`
      }
    }
    const info: FrameInfo = {
      p,
      zoom,
      H,
      s,
      targetId: this.focus.id,
      quad,
      cover: area(clipRect(T, vw, vh)) / (vw * vh),
    }
    for (const cb of this.cbs) cb(info)

    const turning = !!cfg.marks && this.turnNames(now)
    const still =
      !turning &&
      Math.abs(this.targetP - p) < 1e-4 &&
      Math.hypot(parTarget[0] - par[0], parTarget[1] - par[1]) < 1e-4 &&
      this.panTo == null
    return still && this.texReady
  }
}
