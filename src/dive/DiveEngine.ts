// The dive: a zoom into a screen in a painting. The painting is a stack of planes, back to front, and each plane has its own
// zoom exponent and cursor parallax. The first pass composites the planes into a texture. The second one straightens the
// camera, blurs by depth, and adds vignette and grain. A target stands on one plane and uses the exponent of that plane.
import { BLEED } from '../bleed'
import { bindFullScreenTriangle, createProgram, FULL_SCREEN_VERTEX, uniformsOf, type Uniforms } from '../gl'
import { MOBILE } from '../mobile'
import { AdaptiveScale } from './AdaptiveScale'
import type { DiveConfig, DiveLayer, FrameInfo, LayerKind, Quad } from './config'
import { ahead, configUrls, feather, load, picture, repaint, sizeOf, type Picture } from './images'
import { paintGlyphs } from '../glyphs'
import { drawNames, drawTitle, stripOf, titleBand } from './lettering'
import {
  area,
  bounds,
  boxQuad,
  centroid,
  clamp,
  clipRect,
  easeIn,
  I3,
  quadSize,
  quadToQuad,
  roundQuad,
  smooth,
  springStep,
  warp,
  type M3,
} from './math'
import { NameMotion } from './NameMotion'
import { POST_UNIFORMS, postFrag, sceneFrag, sceneUniforms } from './shaders'

const FIT = 1.05 // at the end of the dive the glass is this much larger than the viewport
const OVERSCAN = 1.015
const PARALLAX = 0.008
const MAX_LAYERS = 8
const AMPLITUDE: Partial<Record<LayerKind, number>> = { sky: 0.1, mtn: 0.25, mid: 0.55 } // default parallax, as a fraction of the front plane's
const PAN_STIFFNESS = 13 // 1/s: the row's glide takes about half a second
const POINTER_STIFFNESS = 3.7 // 1/s: how fast the parallax follows the cursor
const NAMES_RISE = 0.15 // how far below its place a name starts, as a fraction of the painting's height
const HOLE = { px: 28, rounded: 0.08 } // the page covers the glass, so nothing is drawn there. px: the blur's reach, rounded: the share of the glass that its round corners take
const GLYPH_ROWS = 7 // of characters in the height of a live name's capitals
const GLYPH_ASPECT = 0.7
const OFF_SCREEN = 40 // px outside the picture after which a target is put away
const UNIT = { scene: 0, lake: 1, plate: 2, detail: 3, name: 4, glyphs: 5, layer0: 6 } // texture units
const NOTHING = 'polygon(0 0,0 0,0 0)'

interface Target {
  id: string
  quad: Quad
  coverSize?: [number, number]
  layer: number
  straighten?: { start: number; end: number }
  radius?: number[]
  // where the glass and its cover straighten to, in px
  straightRect: number[][]
  coverRect: number[][]
  // what the page reads for each frame
  off: boolean
  slot: [number, number]
  matrix: string
  clip: string
  coverMatrix: string
  paneMatrix: string
}

// everything about the camera in one frame
interface View {
  p: number
  zoom: number
  straight: number // 0: as painted, 1: square to the viewer
  H: M3 // from the painting as zoomed to the straightened picture
  inverse: M3
  quad: number[][] // the glass before the straightening
  glass: number[][] // and after it
  blur: number
}

const matrix3d = (from: number[][], to: number[][]) => {
  const h = quadToQuad(from, to)
  return `matrix3d(${h[0]},${h[3]},0,${h[6]},${h[1]},${h[4]},0,${h[7]},0,0,1,0,${h[2]},${h[5]},0,1)`
}
const polygon = (points: number[][]) => `polygon(${points.map(([x, y]) => `${x}px ${y}px`).join(',')})`

export class DiveEngine {
  // The first picture is up, which is the whole painting at rest; and every texture is up. Both reject if the first picture
  // does not come.
  readonly shown: Promise<void>
  readonly ready: Promise<void>

  private readonly canvas: HTMLCanvasElement
  private readonly config: DiveConfig
  private readonly gl: WebGL2RenderingContext
  private readonly reduced: boolean
  private readonly overscan: number
  private disposed = false

  private readonly sceneProgram: WebGLProgram
  private readonly sceneUniforms: Uniforms
  private readonly postProgram: WebGLProgram
  private readonly postUniforms: Uniforms
  private readonly triangle: WebGLBuffer
  private readonly framebuffer: WebGLFramebuffer
  private readonly textures: WebGLTexture[] = [] // by unit

  private readonly layers: DiveLayer[]
  private readonly exponents: number[]
  private readonly amplitudes: number[]
  private readonly panFactors: number[]
  private readonly plateLayer: number
  private planesUp = false // every plane has arrived
  private planesShown = false // they have taken over from the plate
  private detailUp = false
  private plateUp = false
  private imageAspect = 16 / 9
  private plateWidth = 3840

  private readonly targets: Target[]
  private focus: Target

  // layout, in px
  private vw = 1
  private vh = 1
  private dpr = 1
  private scale = 1
  private cover = { dw: 1, dh: 1, ox: 0, oy: 0 } // the painting's box
  private maxZoomLog = 1

  // what moves
  private p = 0
  private zoom = 1
  private targetP = 0
  private H: M3 = I3
  private pan = 0
  private panSpeed = 0
  private panGoal: number | null = null
  private pointer = [0, 0]
  private pointerGoal = [0, 0]
  private parallax = [0, 0]

  // the words in the sky
  private lettering: Promise<void> | null = null
  private titleCrop = -1
  private titleTimer = 0
  private readonly names: NameMotion | null = null
  private readonly nameStrip: [number, number] = [0, 1]
  private namesRise = 1

  // a nested scene draws only what changed (see drawScene)
  private seen: [number, number] = [0, 1]
  private dirty = true
  private drawn: { view: number[]; seen: [number, number] } = { view: [], seen: [0, 0] }

  // the frame loop
  private readonly quality = new AdaptiveScale(MOBILE)
  private readonly listeners = new Set<(f: FrameInfo) => void>()
  private active = false
  private idle = false
  private raf = 0
  private lastDraw = 0
  private lastFrame = 0
  private clock = 0 // seconds of the scene's own weather
  private stream = 0
  private hasMips = true // the scene texture's filter expects a mip chain

  constructor(canvas: HTMLCanvasElement, config: DiveConfig) {
    this.canvas = canvas
    this.config = config
    // The first picture is on its way before the shaders compile. On a slow line the planes wait for it.
    const [plate, ...rest] = configUrls(config)
    void ahead(plate, true).then(() => rest.forEach(url => ahead(url)))
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    })
    if (!gl) throw new Error('WebGL2 is required')
    this.gl = gl
    this.reduced = config.reducedMotion ?? false
    this.overscan = config.overscan ?? OVERSCAN
    this.pan = config.pan ?? 0

    const layers = config.layers
    if (layers.length > MAX_LAYERS) throw new Error(`at most ${MAX_LAYERS} planes`)
    this.layers = layers
    this.exponents = layers.map(l => l.exponent)
    this.amplitudes = layers.map(l => l.amp ?? AMPLITUDE[l.kind ?? 'plain'] ?? 1)
    this.panFactors = layers.map(l => l.pan ?? 1)
    const mid = layers.findIndex(l => l.kind === 'mid')
    this.plateLayer = config.plateLayer ?? (mid >= 0 ? mid : layers.length - 1)
    if (config.marks) {
      this.names = new NameMotion(config.marks.stops)
      this.nameStrip = stripOf(config.marks)
    }
    this.targets = config.targets.map(t => ({
      ...t,
      layer: t.layer ?? layers.length - 1,
      straightRect: [],
      coverRect: [],
      off: false,
      slot: [1, 1],
      matrix: '',
      clip: 'none',
      coverMatrix: '',
      paneMatrix: '',
    }))
    this.focus = this.target(config.focusTargetId) ?? this.targets[0]

    this.sceneProgram = createProgram(
      gl,
      FULL_SCREEN_VERTEX,
      sceneFrag(layers, !!config.lake, !!config.detail, config.marks),
    )
    this.sceneUniforms = uniformsOf(gl, this.sceneProgram, sceneUniforms(layers))
    this.postProgram = createProgram(gl, FULL_SCREEN_VERTEX, postFrag(config.lite ? 8 : 16))
    this.postUniforms = uniformsOf(gl, this.postProgram, POST_UNIFORMS)
    this.triangle = bindFullScreenTriangle(gl)
    this.framebuffer = this.createTextures()
    this.setConstants()
    this.resize()

    const first = this.loadFirst()
    this.shown = first.then(() => {})
    this.ready = first.then(figures => this.loadRest(figures))
  }

  /* ---------------------------------------------------------------- textures */
  private createTextures() {
    const { gl, config, layers } = this
    this.createTexture(UNIT.scene, false)
    const framebuffer = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    const scene = this.textures[UNIT.scene]
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, scene, 0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    for (let unit = 1; unit < UNIT.layer0 + layers.length; unit++) {
      this.createTexture(unit, true)
      if (unit !== UNIT.plate && !layers[unit - UNIT.layer0]?.mirror) continue
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT)
      if (config.wide) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT)
    }
    // empty until their pictures come
    for (const unit of [UNIT.detail, UNIT.name, UNIT.glyphs, ...layers.map((_, i) => UNIT.layer0 + i)])
      this.upload(unit, null, gl.RGBA)
    this.upload(UNIT.lake, null, gl.RED)
    return framebuffer
  }

  private createTexture(unit: number, anisotropic: boolean) {
    const { gl } = this
    const texture = gl.createTexture()!
    this.textures[unit] = texture
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    const extension = anisotropic && gl.getExtension('EXT_texture_filter_anisotropic')
    if (!extension) return
    const most = Math.min(8, gl.getParameter(extension.MAX_TEXTURE_MAX_ANISOTROPY_EXT))
    gl.texParameterf(gl.TEXTURE_2D, extension.TEXTURE_MAX_ANISOTROPY_EXT, most)
  }

  // `null` gives one empty texel
  private upload(unit: number, source: TexImageSource | null, format: number) {
    const { gl } = this
    const internal = format === gl.RGBA ? gl.RGBA8 : format === gl.RGB ? gl.RGB8 : gl.R8
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, format === gl.RGBA)
    if (source) gl.texImage2D(gl.TEXTURE_2D, 0, internal, format, gl.UNSIGNED_BYTE, source)
    else gl.texImage2D(gl.TEXTURE_2D, 0, internal, 1, 1, 0, format, gl.UNSIGNED_BYTE, new Uint8Array(4))
    gl.generateMipmap(gl.TEXTURE_2D)
  }

  // the uniforms that never change
  private setConstants() {
    const { gl, config, layers, sceneUniforms: u } = this
    gl.useProgram(this.sceneProgram)
    gl.uniform1i(u.uLake, UNIT.lake)
    gl.uniform1i(u.uPlate, UNIT.plate)
    gl.uniform1i(u.uDet, UNIT.detail)
    gl.uniform1i(u.uName, UNIT.name)
    gl.uniform1i(u.uGlyphs, UNIT.glyphs)
    layers.forEach((layer, i) => {
      gl.uniform1i(u[`uL${i}`], UNIT.layer0 + i)
      if (layer.ground) gl.uniform4f(u[`uG${i}`], ...layer.ground)
    })
    gl.uniform4f(u.uDetRect, 0, 0, 1, 1)
    gl.uniform1f(u.uDetScale, 1)
    gl.uniform1f(u.uDetW, 0)
    const title = config.nameTexture
    gl.uniform1i(u.uNameAt, config.marks ? 1 : title ? Math.min(title.behindLayerIndex, layers.length) : -1)
    gl.uniform1f(u.uNameBand, title ? titleBand(title) : 1)
    // the glass with its frame around it: about 40 px, and 65 px below
    const glass = bounds(this.focus.quad)
    gl.uniform4f(u.uBezel, glass.left - 0.01, glass.top - 0.012, glass.right + 0.01, glass.bottom + 0.03)
    const scales = layers.map(l => l.preScale ?? 1)
    gl.uniform1fv(u.uPre, scales)
    gl.uniform1fv(u.uAmp, this.amplitudes)
    const moon = layers.find(l => l.moon)?.moon
    gl.uniform3f(u.uMoon, moon?.cx ?? 0, moon?.cy ?? 0, moon?.r ?? 0)
    gl.uniform1f(u.uHorizon, config.horizon ?? 1)
    gl.useProgram(this.postProgram)
    gl.uniform1i(this.postUniforms.uScene, UNIT.scene)
  }

  /* ---------------------------------------------------------------- pictures */
  // An upload of a 4K picture is about 30 MB and blocks the main thread, so there is one per frame. A hidden tab has no
  // frames, and nobody who waits for one.
  private nextFrame() {
    return document.visibilityState === 'visible'
      ? new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      : Promise.resolve()
  }

  // The plate, and the figures that stand on it: the whole painting, flat. Returns the index of the figures' plane, or -1.
  private async loadFirst() {
    const { config, gl } = this
    const url = config.backplate ?? config.layers[0].url
    const plate = await picture(url)
    if (this.disposed) return -1
    const [width, height] = sizeOf(plate)
    this.imageAspect = width / height
    this.plateWidth = width
    if (!(await this.put(UNIT.plate, url, gl.RGB, plate))) throw new Error('the first picture is empty')
    const figures = this.layers.findIndex(l => l.stamps)
    if (figures >= 0 && !(await this.put(UNIT.layer0 + figures, this.layers[figures].url, gl.RGBA)))
      throw new Error('the figures are empty')
    if (this.disposed) return -1
    this.plateUp = true
    this.resize()
    await this.lettering
    return figures
  }

  // The planes show together or not at all: a mix would show the plate's own figures next to those of the planes. If one of
  // them does not come, the plate stands alone.
  private async loadRest(figures: number) {
    if (this.disposed) return
    const { config, gl } = this
    const planes = [...this.layers.entries()].filter(([i]) => i !== figures)
    const get = (n: number) => (planes[n] ? picture(planes[n][1].url).catch(() => null) : null)
    let complete = true
    let coming = get(0)
    for (const [n, [i, layer]] of planes.entries()) {
      const plane = await coming
      if (this.disposed) return
      coming = get(n + 1) // the next one is decoded, off this thread, while this one goes up
      await this.nextFrame()
      complete = !!plane && (await this.put(UNIT.layer0 + i, layer.url, gl.RGBA, plane)) && complete
      if (this.disposed) return
    }
    await this.nextFrame()
    const lake = config.lake && (await load(config.lake).catch(() => null))
    if (this.disposed) return
    if (lake) this.upload(UNIT.lake, feather(lake), gl.RED)
    const { detail } = config
    const detailUp = detail && (await this.put(UNIT.detail, detail.url, gl.RGBA).catch(() => false))
    if (this.disposed) return
    if (detailUp) {
      gl.useProgram(this.sceneProgram)
      gl.uniform4f(this.sceneUniforms.uDetRect, ...detail.rect)
      gl.uniform1f(this.sceneUniforms.uDetScale, detail.sourceScale)
      this.detailUp = true
    }
    this.planesUp = complete
    this.resize()
    this.wake()
  }

  // One picture into its texture; false if the texture stays empty. A phone that is short of memory drops a decoded picture
  // without an error, so there the texture is read back, and an empty one is painted again another way.
  private async put(unit: number, url: string, format: number, source?: Picture) {
    const pic = source ?? (await picture(url))
    if (this.disposed) return false
    const [width, height] = sizeOf(pic)
    this.upload(unit, pic, format)
    const filled = !MOBILE || this.isFilled(unit, width, height)
    if ('close' in pic) pic.close()
    if (filled) return true
    const canvas = await repaint(url)
    if (this.disposed) return false
    this.upload(unit, canvas, format)
    const filledNow = this.isFilled(unit, canvas.width, canvas.height)
    canvas.width = canvas.height = 0 // frees its memory now
    return filledNow
  }

  // looks at one of the texture's smallest mips
  private isFilled(unit: number, width: number, height: number) {
    const { gl } = this
    const level = Math.floor(Math.log2(Math.max(width, height))) - 2,
      w = Math.max(1, width >> level),
      h = Math.max(1, height >> level),
      pixels = new Uint8Array(w * h * 4)
    const framebuffer = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    const texture = this.textures[unit]
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, level)
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
    if (complete) gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.deleteFramebuffer(framebuffer)
    // the plate has no alpha of its own, so any colour counts there
    const isAlpha = (i: number) => i % 4 === 3
    return complete && pixels.some((v, i) => v > 0 && isAlpha(i) !== (unit === UNIT.plate))
  }

  /* ---------------------------------------------------------------- the words in the sky */
  // The title depends on where the view cuts the painting, so it is drawn again after a resize, but not at every step of one.
  private layoutLettering() {
    const { marks, nameTexture } = this.config
    if (marks) this.lettering ??= this.renderNames()
    if (!nameTexture || this.leftEdge() === this.titleCrop) return
    clearTimeout(this.titleTimer)
    if (this.titleCrop < 0) this.lettering = this.renderTitle()
    else this.titleTimer = window.setTimeout(() => void this.renderTitle(), 150)
  }
  // the painting's x at the view's left edge
  private leftEdge() {
    return Math.max(0, (1 - (this.vw * this.overscan) / this.cover.dw) / 2) + (this.panGoal ?? this.pan)
  }
  private async renderTitle() {
    const crop = (this.titleCrop = this.leftEdge())
    const visible = (this.vw * this.overscan) / this.cover.dw
    const { canvas, band } = await drawTitle(this.config.nameTexture!, crop, visible, this.vw < this.vh)
    if (this.disposed) return
    this.upload(UNIT.name, canvas, this.gl.RGBA)
    this.gl.useProgram(this.sceneProgram)
    this.gl.uniform1f(this.sceneUniforms.uNameBand, band)
    this.wake()
  }
  private async renderNames() {
    const { gl, nameStrip: strip, sceneUniforms: u } = this
    const marks = this.config.marks!
    const { canvas, span, cols, rows } = await drawNames(marks, strip, this.imageAspect)
    if (this.disposed) return
    gl.useProgram(this.sceneProgram)
    gl.uniform4f(u.uNameGrid, marks.words[0].x - span / 2, span, cols, rows)
    gl.uniform2f(u.uNameRow, strip[0], 1 / (strip[1] - strip[0]))
    this.upload(UNIT.name, canvas, gl.RGBA)
    const live = marks.words.find(word => word.live)
    if (live) {
      const height = live.cap / GLYPH_ROWS,
        width = height * GLYPH_ASPECT
      const [top, bottom] = strip
      gl.uniform2f(u.uGlyphGrid, (span * this.imageAspect) / width, (bottom - top) / height)
      gl.uniform1f(u.uGlyphBase, (live.baseline - top) / height)
      this.upload(UNIT.glyphs, paintGlyphs(48, 64), gl.RGBA)
    }
    this.redraw()
  }
  setName(stop: number, cell: number, atOnce = false) {
    this.names?.setWord(stop, cell, atOnce || this.reduced)
    this.dirty = true
    this.wake()
  }
  showNames(isShown: (stop: number) => boolean, atOnce = false) {
    this.names?.show(isShown, atOnce || this.reduced)
    this.dirty = true
    this.wake()
  }

  /* ---------------------------------------------------------------- layout */
  // A scene is laid out in its canvas's own box: the viewport, or the slot on the glass of the scene around it.
  resize(scale = this.scale) {
    const { gl, canvas } = this
    this.scale = scale
    this.vw = canvas.clientWidth || innerWidth
    this.vh = canvas.clientHeight || innerHeight
    this.dpr = Math.min(devicePixelRatio || 1, 2) * scale * this.quality.value
    canvas.width = Math.round(this.vw * this.dpr)
    canvas.height = Math.round(this.vh * this.dpr)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.textures[UNIT.scene])
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, canvas.width, canvas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    this.hasMips = false
    this.layoutTargets(this.layoutPainting())
    this.layoutLettering()
    // A new canvas width clears the canvas, so it is painted again now and not in the next frame: a nested scene at rest has
    // no next frame.
    this.redraw()
    if (this.plateUp) this.frame(performance.now())
  }
  private redraw() {
    this.dirty = true
    this.seen = [0, 1]
    this.wake()
  }

  // The composition belongs to the part between a phone browser's bars, and the painting goes on behind them. The slot of a
  // nested scene has the shape of the glass, so it can be taller than the screen. It is composed for the screen in the
  // middle of it, and so nothing changes its size at the moment when it becomes the screen.
  private layoutPainting() {
    const { vw, vh, config } = this
    const spare = Math.max(0, vh - BLEED.top - BLEED.bottom - innerHeight) / 2
    const top = BLEED.top + spare,
      bottom = BLEED.bottom + spare
    const height = vh - top - bottom
    const box = height + (config.cover === 'all' ? bottom : 0)
    const dh = MOBILE
      ? Math.max(vw / this.imageAspect, box * this.overscan)
      : Math.max(Math.min(vw, innerWidth) / this.imageAspect, box) * this.overscan
    const dw = dh * this.imageAspect
    this.cover = { dw, dh, ox: (vw - dw) / 2, oy: top + (box - dh) / 2 - (config.lift ?? 0) * dh }
    return { top, height }
  }

  private layoutTargets({ top, height }: { top: number; height: number }) {
    const { vw, vh, cover } = this
    const glassSize = (t: Target) => {
      const [w, h] = quadSize(t.quad)
      return [w * cover.dw, h * cover.dh]
    }
    const [w, h] = glassSize(this.focus)
    this.maxZoomLog = Math.log(Math.max((FIT * vw) / w, (FIT * vh) / h)) / this.exponents[this.focus.layer]
    for (const t of this.targets) {
      // The glass straightens to a rect of its own shape that covers the viewport, so nothing on it is ever squeezed. In a wide
      // window a glass with a cover takes the viewport's shape: its page is not mapped onto it, and the cover keeps its own.
      if (vw < vh || !t.coverSize) {
        const [gw, gh] = glassSize(t)
        const width = Math.max(vw, (vh * gw) / gh),
          tall = (width * gh) / gw
        t.straightRect = boxQuad(width, tall, (vw - width) / 2, (vh - tall) / 2)
      } else t.straightRect = boxQuad(vw, vh)
      if (!t.coverSize) continue
      const [cw, ch] = t.coverSize,
        k = Math.min(vw / cw, height / ch)
      t.coverRect = boxQuad(cw * k, ch * k, (vw - cw * k) / 2, top + (height - ch * k) / 2)
    }
  }

  /* ---------------------------------------------------------------- geometry */
  private target(id: string) {
    return this.targets.find(t => t.id === id)
  }
  // From a fraction of the painting to px, on a plane with this exponent, amplitude and pan factor. The zoom is about the
  // focus.
  private project([x, y]: number[], exponent: number, amplitude: number, panFactor: number) {
    const { cover, parallax } = this
    const zoom = Math.pow(this.zoom, exponent)
    const [cx, cy] = centroid(this.focus.quad)
    return [
      cover.ox + (cx + (x - cx) * zoom - parallax[0] * amplitude - this.pan * panFactor) * cover.dw,
      cover.oy + (cy + (y - cy) * zoom - parallax[1] * amplitude) * cover.dh,
    ]
  }
  private projectOn(layer: number, points: number[][]) {
    return points.map(point =>
      this.project(point, this.exponents[layer], this.amplitudes[layer], this.panFactors[layer]),
    )
  }
  // the same, after the straightening
  projectPoint(x: number, y: number, exponent = 1) {
    const i = this.exponents.indexOf(exponent)
    return warp(this.H, this.project([x, y], exponent, this.amplitudes[i] ?? 1, this.panFactors[i] ?? 1))
  }
  projectQuad(id: string) {
    const t = this.target(id)!
    return this.projectOn(t.layer, t.quad).map(point => warp(this.H, point))
  }

  // Where the words of a cover stand: on the glass, then in their own rect as the camera straightens. On a portrait screen the
  // glass gets wider than the screen, so the words stop at their final size. They stay inside the window.
  private coverQuad(t: Target, { p, quad, straight }: View) {
    const width = (q: number[][]) => Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1])
    const k = Math.min(1, width(t.coverRect) / width(quad))
    const [cx, cy] = centroid(quad)
    const words = quad.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k])
    const { left, right } = bounds(words)
    const inside = left < 0 ? -left : right > this.vw ? Math.max(this.vw - right, -left) : 0
    const shift = inside * smooth(0, 0.25, p)
    return words.map(([x, y], i) => {
      const [toX, toY] = t.coverRect[i]
      return [x + shift + (toX - x - shift) * straight, y + (toY - y) * straight]
    })
  }

  // the glass, drawn in on every side, as the shaders take it; one point when it is too small to matter
  private hole(quad: number[][], px: number) {
    const [cx, cy] = centroid(quad)
    const sides = quad.map(([x, y], i) => Math.hypot(x - quad[(i + 1) % 4][0], y - quad[(i + 1) % 4][1]))
    const k = Math.max(0, 1 - (2 * px) / Math.min(...sides) - (this.focus.radius ? HOLE.rounded : 0))
    return new Float32Array(quad.flatMap(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]))
  }

  /* ---------------------------------------------------------------- what the page reads and sets */
  get progress() {
    return this.p
  }
  get size(): [number, number] {
    return [this.vw, this.vh]
  }
  get renderScale() {
    return this.quality.value
  }
  get isReady() {
    return this.plateUp
  }
  setProgress(target: number) {
    const t = clamp(target, 0, 1)
    if (t === this.targetP) return
    this.targetP = t
    this.wake()
  }
  setTarget(id: string) {
    const t = this.target(id)
    if (!t || t === this.focus) return
    this.focus = t
    this.layoutTargets(this.layoutPainting()) // the same size, so the textures stay as they are
    this.dirty = true
    this.wake()
  }
  setPointer(x: number, y: number) {
    this.pointerGoal = [x, y]
    if (this.p < 0.9 || this.targetP < 0.9) this.wake() // later the parallax has faded out
  }

  // px: a pan of 1
  get coverWidth() {
    return this.cover.dw
  }
  get panNow() {
    return this.pan
  }
  // Slides the view sideways: its centre shows the painting's x = 0.5 + v. The zoom is about the focus, so the pan loses its
  // effect in a dive. `glide`: on a spring, from here, at the present speed or at `speed` (per second), the finger's own.
  setPan(v: number, glide = false, speed = this.panSpeed) {
    if (glide && !this.reduced) {
      if (this.panGoal == null) this.lastFrame = performance.now() // the glide starts now, not at the last frame
      this.panGoal = v
      this.panSpeed = speed
    } else this.putPan(v)
    this.layoutLettering()
    this.wake()
  }
  private putPan(v: number) {
    this.pan = v
    this.panSpeed = 0
    this.panGoal = null
  }
  // For a nested scene, moved by the zoom around it. rise: how far its names have come up. seen: the part of its width that
  // is in view, both 0..1. Only that part is drawn.
  approach(rise: number, pan: number, seen: [number, number]) {
    if (rise === this.namesRise && pan === this.pan) return
    if (pan !== this.pan) {
      this.putPan(pan)
      this.dirty = true
    }
    this.namesRise = rise
    this.seen = seen
    this.wake()
  }

  onFrame(listener: (f: FrameInfo) => void) {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  // CSS for the page on a target's glass. A page is either mapped onto it (matrix, laid out in the slot's size) or stands
  // still behind it (clip).
  getOverlayMatrix(id: string) {
    return this.target(id)?.matrix ?? ''
  }
  getOverlaySlot(id: string) {
    return this.target(id)?.slot ?? this.size
  }
  getOverlayClip(id: string) {
    return this.target(id)?.clip ?? 'none'
  }
  // coverSize box -> the words' place, and -> the whole glass
  getCoverMatrix(id: string) {
    return this.target(id)?.coverMatrix ?? ''
  }
  getPaneMatrix(id: string) {
    return this.target(id)?.paneMatrix ?? ''
  }
  // wholly outside the picture
  isOff(id: string) {
    return this.target(id)?.off ?? true
  }

  start() {
    this.active = true
    this.wake()
  }
  stop() {
    this.active = false
  }
  // frees what is on the GPU but keeps the context, because the same canvas can be used again
  dispose() {
    const { gl } = this
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.raf = 0
    clearTimeout(this.titleTimer)
    this.listeners.clear()
    for (const texture of this.textures) gl.deleteTexture(texture)
    gl.deleteFramebuffer(this.framebuffer)
    gl.deleteBuffer(this.triangle)
    gl.deleteProgram(this.sceneProgram)
    gl.deleteProgram(this.postProgram)
  }

  /* ---------------------------------------------------------------- the frame loop */
  // A scene that is not active draws only until it stands still.
  private wake() {
    this.idle = false
    if (!this.raf && !this.disposed) this.raf = requestAnimationFrame(this.loop)
  }
  private loop = (now: number) => {
    this.raf = 0
    const changed = this.quality.update(now, {
      watched: this.active && document.visibilityState === 'visible',
      resting: this.targetP === this.p && (this.p === 0 || this.p === 1),
      idle: this.idle,
    })
    if (changed) this.resize()
    // When only the water and the stars move, 30 frames a second are enough. On a cover the page hides nearly all of the
    // painting, so it stands still until the next input.
    const wait = !this.idle ? 0 : this.p > 0.7 ? Infinity : 30
    if (now - this.lastDraw >= wait) {
      this.lastDraw = now
      this.idle = true
      this.idle = this.frame(now) && this.idle // a listener can wake it
    }
    if (this.active || !this.idle) this.raf = requestAnimationFrame(this.loop)
  }

  // the picture as it is now, drawn again so that the same task can read it
  still() {
    this.dirty = true
    this.frame(performance.now())
    return this.canvas
  }

  // returns true when nothing moves
  private frame(now: number): boolean {
    const dt = clamp((now - this.lastFrame) / 1000, 0, 0.1)
    this.lastFrame = now
    if (this.active) this.clock += dt // the weather of a nested scene stands still
    this.stream += dt // but a name's characters also move while it comes up
    this.p = this.targetP // src/scroll.ts makes the movement; a second filter here would only delay it
    const panning = this.stepPan(Math.min(dt, 0.05))
    const following = this.stepPointer(Math.min(dt, 0.05))
    const view = this.look()
    if (this.plateUp) this.draw(view)
    for (const t of this.targets) this.updateTarget(t, view)
    const { vw, vh } = this
    const info: FrameInfo = {
      p: view.p,
      H: view.H,
      quad: view.quad,
      targetId: this.focus.id,
      cover: area(clipRect(view.glass, vw, vh)) / (vw * vh),
    }
    for (const listener of this.listeners) listener(info)
    const naming = this.names?.step(now) ?? false
    return this.plateUp && !panning && !following && !naming && Math.abs(this.targetP - this.p) < 1e-4
  }

  private stepPan(dt: number) {
    if (this.panGoal == null) return false
    const [x, speed] = springStep(this.pan - this.panGoal, this.panSpeed, PAN_STIFFNESS, dt)
    if (Math.abs(x) < 1e-4 && Math.abs(speed) < 2e-3) {
      this.putPan(this.panGoal)
      return false
    }
    this.pan = this.panGoal + x
    this.panSpeed = speed
    return true
  }

  private stepPointer(dt: number) {
    const k = 1 - Math.exp(-POINTER_STIFFNESS * dt)
    this.pointer = this.pointer.map((v, i) => v + (this.pointerGoal[i] - v) * k)
    const strength = (this.config.parallax ?? PARALLAX) * (1 - smooth(0.3, 0.9, this.p))
    this.parallax = this.pointer.map(v => (this.reduced ? 0 : v * strength))
    return Math.hypot(this.pointerGoal[0] - this.pointer[0], this.pointerGoal[1] - this.pointer[1]) >= 1e-4
  }

  // the camera for the present progress
  private look(): View {
    const { p, focus } = this
    this.zoom = Math.exp(easeIn(p) * this.maxZoomLog)
    const { start, end } = focus.straighten ?? this.config.straighten
    const straight = smooth(start, end, p)
    const quad = this.projectOn(focus.layer, focus.quad)
    const glass = quad.map(([x, y], i) => {
      const [toX, toY] = focus.straightRect[i]
      return [x + (toX - x) * straight, y + (toY - y) * straight]
    })
    this.H = straight > 0 ? quadToQuad(quad, glass) : I3
    return {
      p,
      zoom: this.zoom,
      straight,
      H: this.H,
      inverse: straight > 0 ? quadToQuad(glass, quad) : I3,
      quad,
      glass,
      blur: this.reduced ? 0 : smooth(0.15, 0.8, p),
    }
  }

  private draw(view: View) {
    const { gl } = this
    const fade = smooth(0.93, 1, view.p)
    if (fade >= 1) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.clearColor(0, 0, 0, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      return
    }
    // Nothing is straightened, blurred or dark yet, so the second pass would only add the grain. The first one can do that too,
    // and a whole picture less goes through the memory. A nested scene needs its scene texture: it draws only parts of it again.
    const direct = this.active && !view.straight && view.blur <= 0.002 && !fade
    this.drawScene(view, direct)
    if (direct) return
    this.setSceneFilter(view.blur > 0.002)
    this.drawPost(view, fade)
  }

  // the first pass: the planes, into the scene texture
  private drawScene({ p, zoom, quad, blur }: View, direct = false) {
    const { gl, canvas, config, cover, focus, sceneUniforms: u } = this
    // the planes take over from the plate only at rest, where the two are the same picture
    if (this.planesUp && (p < 0.01 || p > 0.99)) this.planesShown = true
    const plate = this.planesShown ? this.plateLayer : focus.layer // a plate that stands alone goes with the glass
    const zooms = this.exponents.map(e => Math.pow(zoom, e))
    const pans = this.panFactors.map(k => this.pan * k)
    const magnification = ((config.dofMagnification * cover.dw) / this.plateWidth) * smooth(0.15, 0.3, p)

    gl.useProgram(this.sceneProgram)
    gl.bindFramebuffer(gl.FRAMEBUFFER, direct ? null : this.framebuffer)
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.uniform2f(u.uRes, this.vw, this.vh)
    gl.uniform4f(u.uCov, cover.ox, cover.oy, cover.dw, cover.dh)
    gl.uniform1f(u.uDpr, this.dpr)
    gl.uniform1f(u.uImgAspect, this.imageAspect)
    gl.uniform1f(u.uPlanes, this.planesShown ? 1 : 0)
    gl.uniform1f(u.uPlateE, this.exponents[plate])
    gl.uniform1f(u.uZp, zooms[plate])
    gl.uniform1f(u.uAmpP, this.amplitudes[plate])
    gl.uniform1f(u.uPanP, pans[plate])
    gl.uniform1f(u.uMagP, magnification * zooms[plate])
    gl.uniform1fv(u.uZ, zooms)
    gl.uniform1fv(u.uPanL, pans)
    gl.uniform1f(u.uZoom, zoom)
    gl.uniform1f(u.uMag, magnification)
    gl.uniform1f(u.uFocusE, this.exponents[focus.layer])
    gl.uniform2fv(u.uHole, this.hole(quad, direct ? 3 : HOLE.px))
    gl.uniform1f(u.uGrain, direct ? this.clock : -1)
    gl.uniform2f(u.uFocus, ...centroid(focus.quad))
    gl.uniform2f(u.uPar, this.parallax[0], this.parallax[1])
    gl.uniform1f(u.uTime, this.reduced ? 0 : this.clock)
    gl.uniform1f(u.uDof, blur)
    gl.uniform1f(u.uDetW, this.detailUp ? smooth(0.35, 0.6, p) : 0)
    gl.uniform1f(u.uNameA, 1 - smooth(0.45, 0.8, p))
    gl.uniform1f(u.uNameY, (1 - this.namesRise) * NAMES_RISE)
    this.setNamePlaces()
    this.limitToChange(p, zooms[0])
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.disable(gl.SCISSOR_TEST)
    this.dirty = direct // the scene texture does not have this picture
  }

  // for each name: its word on the sheet, and how far it is from its place, in cells and in strips
  private setNamePlaces() {
    const { gl, names, sceneUniforms: u } = this
    const { marks } = this.config
    if (!marks || !names) return
    const height = this.nameStrip[1] - this.nameStrip[0]
    const places = names.names.flatMap((name, stop) => {
      const [dx, dy] = marks.follow(stop, this.pan, innerWidth / this.cover.dw)
      const depth = Math.max(NAMES_RISE, marks.words[stop].sink) // until the ground hides all of it
      const down = (1 - name.up) ** 3 * depth + (1 - this.namesRise) * (depth - NAMES_RISE)
      return [name.cell, dx / (marks.gap * marks.pan), (dy + down) / height]
    })
    gl.uniform1f(u.uNamePan, this.pan * marks.pan)
    gl.uniform1f(u.uStream, this.reduced ? 0 : this.stream)
    gl.uniform3fv(u.uNames, places)
  }

  // A nested scene keeps its last picture, and draws again only the strip of sky in which its names move. That is right only
  // while nothing else has moved. Another view needs all of it, and so does a part that was out of sight until now.
  private limitToChange(p: number, skyZoom: number) {
    const { gl, canvas, cover, parallax } = this
    const nested = !this.active && p === 0 && !!this.config.marks
    const view = [this.pan, ...parallax, ...Object.values(cover), canvas.width, canvas.height, skyZoom]
    const same = !this.dirty && view.every((v, i) => v === this.drawn.view[i])
    let [left, right] = nested ? this.seen : [0, 1]
    const uncovered = same && (left < this.drawn.seen[0] || right > this.drawn.seen[1])
    if (uncovered) [left, right] = [0, 1]
    const all = !same || uncovered
    if (all) this.drawn = { view, seen: [left, right] }
    if (!nested) return
    const x = Math.floor(left * canvas.width),
      width = Math.ceil(right * canvas.width) - x
    const row = (y: number) => canvas.height - (cover.oy + y * cover.dh) * this.dpr // GL counts from the bottom
    const [top, bottom] = this.nameStrip
    const y0 = all ? 0 : Math.floor(row(bottom)),
      y1 = all ? canvas.height : Math.ceil(row(top))
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(x, y0, width, y1 - y0)
  }

  // The mip chain of the scene is large and only the blur needs it. The filter must change with it: a mip-filtered texture
  // without mips is incomplete, and reads as black.
  private setSceneFilter(mips: boolean) {
    const { gl } = this
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.textures[UNIT.scene])
    if (mips !== this.hasMips)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    this.hasMips = mips
    if (mips) gl.generateMipmap(gl.TEXTURE_2D)
  }

  // the second pass: from the scene texture to the canvas
  private drawPost({ inverse, glass, blur }: View, fade: number) {
    const { gl, canvas, focus, postUniforms: u } = this
    const [focusPoint] = this.projectOn(focus.layer, [centroid(focus.quad)])
    gl.useProgram(this.postProgram)
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.uniform2f(u.uRes, this.vw, this.vh)
    gl.uniform1f(u.uDpr, this.dpr)
    gl.uniform2f(u.uFpx, focusPoint[0], focusPoint[1])
    gl.uniform1f(u.uDof, blur)
    gl.uniform1f(u.uTime, this.active ? this.clock : 0)
    gl.uniform1f(u.uFade, fade)
    gl.uniformMatrix3fv(u.uHinv, true, inverse)
    gl.uniform2fv(u.uHole, this.hole(glass, 3))
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  private updateTarget(t: Target, view: View) {
    const { vw, vh } = this
    const focused = t === this.focus
    const glass = focused ? view.glass : this.projectOn(t.layer, t.quad).map(q => warp(view.H, q))
    const { left, top, right, bottom } = bounds(glass)
    const off =
      !focused &&
      (right < -OFF_SCREEN || left > vw + OFF_SCREEN || bottom < -OFF_SCREEN || top > vh + OFF_SCREEN)
    if (off && t.off) return
    t.off = off
    // The slot of the focus has the size of its straight rect. Once straight, it is the viewport itself. The page in it is
    // laid out again and shows the same middle part, so nobody sees the change.
    const arrived = focused && view.straight >= 1
    const { left: x0, top: y0, right: x1, bottom: y1 } = bounds(t.straightRect)
    t.slot = focused && !arrived ? [x1 - x0, y1 - y0] : [vw, vh]
    t.matrix = matrix3d(boxQuad(...t.slot), arrived ? boxQuad(vw, vh) : glass)
    t.clip = arrived ? 'none' : this.clipOf(t, glass, view)
    if (!t.coverSize) return
    const box = boxQuad(...t.coverSize)
    t.coverMatrix = matrix3d(box, focused ? this.coverQuad(t, view) : glass)
    t.paneMatrix = matrix3d(box, glass)
  }

  // the outline of the glass, with its round corners. The corners of the focus get sharp as it straightens.
  private clipOf(t: Target, glass: number[][], { straight, H }: View) {
    const focused = t === this.focus
    if (!t.radius) return focused ? polygon(glass) : this.clipToScreen(glass)
    const rounded = roundQuad(t.quad, t.radius, this.imageAspect, focused ? 1 - straight : 1)
    return this.clipToScreen(this.projectOn(t.layer, rounded).map(q => warp(H, q)))
  }
  private clipToScreen(points: number[][]) {
    const inside = clipRect(points, this.vw, this.vh)
    return inside.length < 3 ? NOTHING : polygon(inside)
  }
}
