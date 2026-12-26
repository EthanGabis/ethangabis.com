import type { DiveConfig } from './config'

// decode() finishes the work on a codec thread, so texImage2D does not have to decode a 4K frame on the main one.
// Memoised by URL: the constructor kicks every fetch off before it compiles its shaders (a big one costs a second or two
// of main thread), so the network and the codecs work through the images while the GPU driver is busy — and loadAll()
// then simply awaits what is already in flight.
const inflight = new Map<string, Promise<HTMLImageElement>>()
export const load = (src: string) => {
  const hit = inflight.get(src); if (hit) return hit
  const i = new Image(); i.src = src
  // decode() is the fast path, but a background tab may never run it — so race it against onload, which always fires
  const done = new Promise<HTMLImageElement>((res, rej) => { i.onload = () => res(i); i.onerror = () => rej(new Error('load ' + src)) })
  const q = Promise.race([i.decode().then(() => i), done]).catch(() => done)
  inflight.set(src, q); return q
}
// every image a config names, so they can be started early (here) or warmed by whoever mounts the scene
export const configUrls = (cfg: DiveConfig): string[] => [
  cfg.backplate ?? cfg.layers[0].url, ...cfg.layers.map(l => l.url),
  ...(cfg.lake ? [cfg.lake] : []), ...(cfg.detail ? [cfg.detail.url] : []),
]
export function feather(img: HTMLImageElement) {
  const c = document.createElement('canvas'); c.width = 480; c.height = 270
  const x = c.getContext('2d')!; x.fillStyle = '#000'; x.fillRect(0, 0, 480, 270)
  x.filter = 'blur(5px)'; x.drawImage(img, 0, 0, 480, 270); return c
}
