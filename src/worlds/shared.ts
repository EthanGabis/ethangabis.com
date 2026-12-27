import { BLEED } from '../bleed'
import { MOBILE } from '../mobile'
import { useEffect, useRef, useState, type SyntheticEvent } from 'react'

export const ARRIVE = 0.995 // p at which the site owns the viewport and the pointer
export const PASS = [0.82, 1] as const // passing through the pane: the cover blurs, scales on past the camera and fades
// a world only ever sees its own dive (p = 0 while another screen is the target); box: its glass, in the world's own px;
// at: where the world's viewport-sized layer sits (viewport px) — it follows the glass centroid but never lets its edge into the glass
export interface WorldFrame {
  p: number
  box: [number, number, number, number]
  at: [number, number]
}
// calm: how many quiet moments the desert has had since it was built (heavy pages load one by one, in those); awake: the desert is open
// and pages may move in it; diving: on the way into this very one
export interface WorldProps {
  onFrame: Feed
  arrived: boolean
  calm: number
  awake: boolean
  diving: boolean
}
export type Feed = (cb: (f: WorldFrame) => void) => () => void

// Vite serves the SPA index for any missing .html path, so "exists" means the body is not our own index.html.
export function useIframe(url: string) {
  const ref = useRef<HTMLIFrameElement>(null)
  const [ok, setOk] = useState<boolean | null>(null)
  useEffect(() => {
    let live = true
    fetch(url)
      .then(r => (r.ok ? r.text() : ''))
      .then(t => live && setOk(!!t && !t.includes('/src/main.tsx')))
      .catch(() => live && setOk(false))
    return () => {
      live = false
    }
  }, [url])
  return { ref, ok }
}

// a focused same-origin iframe swallows keys: relay Esc (from it and from any same-origin iframe nested in it — the
// monitor's #ui) so the app's "back" still works from inside a world
const hookEsc = (w: Window) => {
  try {
    w.addEventListener('keydown', e => {
      if (e.key === 'Escape') dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    for (const f of w.document.querySelectorAll('iframe')) {
      f.addEventListener('load', () => hookEsc(f.contentWindow!))
      if (f.contentWindow?.document.readyState === 'complete') hookEsc(f.contentWindow)
    }
  } catch {
    /* cross-origin frame: no relay */
  }
}
export const relayEsc = ({ currentTarget }: SyntheticEvent<HTMLIFrameElement>) => {
  if (currentTarget.contentWindow) hookEsc(currentTarget.contentWindow)
}

// The room a project keeps in its top row for the site's two buttons (.bar in index.css); both projects read these.
const INSETS = { wide: { left: 98, right: 112, top: 68 }, narrow: { left: 50, right: 50, top: 64 } }
export function keepRoom(w: Window | null | undefined) {
  try {
    for (const [side, px] of Object.entries({
      ...INSETS[MOBILE ? 'narrow' : 'wide'],
      'safe-top': BLEED.top,
      'safe-bottom': BLEED.bottom,
    }))
      w?.document.documentElement.style.setProperty(`--embed-${side}`, `${px}px`)
    w?.dispatchEvent(new Event('resize')) // the demo sizes its glass from these
  } catch {
    /* cross-origin frame */
  }
}
