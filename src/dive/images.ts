import { MOBILE } from '../mobile'
import type { DiveConfig } from './config'

// The pictures of a scene. All of them are asked for before the shaders compile, so the network and the image decoders work
// while the main thread is busy.
export type Picture = HTMLImageElement | ImageBitmap | HTMLCanvasElement

export const sizeOf = (pic: Picture): [number, number] =>
  pic instanceof HTMLImageElement ? [pic.naturalWidth, pic.naturalHeight] : [pic.width, pic.height]

// kept until it is used, or fails
function once<T>(make: (src: string) => Promise<T>) {
  const waiting = new Map<string, Promise<T>>()
  const get = (src: string) => {
    let promise = waiting.get(src)
    if (!promise) {
      promise = make(src)
      promise.catch(() => waiting.delete(src))
      waiting.set(src, promise)
    }
    return promise
  }
  return { get, release: (src: string) => waiting.delete(src) }
}

const loadImage = async (src: string) => {
  const image = new Image()
  image.src = src
  const loaded = new Promise<HTMLImageElement>((resolve, reject) => {
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(`could not load ${src}`))
  })
  // decode() works off the main thread, but a background tab may never run it, and onload always fires
  return Promise.race([image.decode().then(() => image), loaded]).catch(() => loaded)
}
const images = once(loadImage)
export const load = images.get

// A phone has little memory for decoded pictures and drops one without an error: its texture is then empty. So a phone only
// downloads the files ahead, and decodes each picture when its turn comes.
const urgent = new Set<string>()
const files = once((src: string) =>
  fetch(src, { priority: urgent.has(src) ? 'high' : 'low' }).then(response => {
    if (!response.ok) throw new Error(`could not load ${src}`)
    return response.blob()
  }),
)
export async function ahead(src: string, first = false) {
  if (first) urgent.add(src)
  await (MOBILE ? files : images).get(src).catch(() => {}) // whoever needs it gets the error
}

export async function picture(src: string): Promise<Picture> {
  if (!MOBILE) {
    const image = await images.get(src)
    images.release(src)
    return image
  }
  const options = { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' } as const
  return createImageBitmap(await files.get(src), options).catch(() => load(src))
}

// the second way in, when the first one gave an empty texture: a canvas cannot be dropped
export async function repaint(src: string) {
  const url = URL.createObjectURL(await files.get(src))
  const image = await loadImage(url)
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  canvas.getContext('2d', { willReadFrequently: true })!.drawImage(image, 0, 0)
  URL.revokeObjectURL(url)
  return canvas
}

// every picture that a scene names, the most urgent one first
export const configUrls = ({ backplate, layers, lake, detail }: DiveConfig): string[] => [
  backplate ?? layers[0].url,
  ...layers.map(layer => layer.url),
  ...(lake ? [lake] : []),
  ...(detail ? [detail.url] : []),
]

// a mask in small, with soft edges
export function feather(mask: HTMLImageElement) {
  const canvas = document.createElement('canvas')
  canvas.width = 480
  canvas.height = 270
  const x = canvas.getContext('2d')!
  x.fillStyle = '#000'
  x.fillRect(0, 0, 480, 270)
  x.filter = 'blur(5px)'
  x.drawImage(mask, 0, 0, 480, 270)
  return canvas
}
