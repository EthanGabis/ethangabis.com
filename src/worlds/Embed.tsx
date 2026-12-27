import { useEffect, useState, type RefObject } from 'react'
import { BLEED } from '../bleed'
import { listen } from '../listen'
import { MOBILE } from '../mobile'

// The room that an embedded page keeps in its top row for the site's two buttons (.bar in index.css), in px.
const ROOM = { wide: { left: 98, right: 112, top: 68 }, narrow: { left: 50, right: 50, top: 64 } }

function keepRoom(page: Window) {
  const room = {
    ...ROOM[MOBILE ? 'narrow' : 'wide'],
    'safe-top': BLEED.top,
    'safe-bottom': BLEED.bottom,
  }
  for (const [side, px] of Object.entries(room))
    page.document.documentElement.style.setProperty(`--embed-${side}`, `${px}px`)
  page.dispatchEvent(new Event('resize')) // the page lays itself out with them
}

// The page in a focused frame gets all keys. Escape goes on to the site, also from a frame inside the frame.
function passEscape(page: Window) {
  page.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  })
  for (const frame of page.document.querySelectorAll('iframe')) {
    frame.addEventListener('load', () => {
      if (frame.contentDocument) passEscape(frame.contentWindow!) // a sandboxed frame, such as a dashboard, has none for us
    })
    if (frame.contentDocument?.readyState === 'complete') passEscape(frame.contentWindow!)
  }
}

interface Props {
  url: string // on this site: both pages are copies in public/
  title: string
  mount: boolean
  frame: RefObject<HTMLIFrameElement | null>
  onLoad: () => void
}

// A whole page behind the glass. It fades in when it has loaded, and stays.
export function Embed({ url, title, mount, frame, onLoad }: Props) {
  const [found, setFound] = useState<boolean | null>(null)
  const [loaded, setLoaded] = useState(false)

  // a frame shows the browser's own error page and tells nobody, so the file is asked for first
  useEffect(() => {
    const abort = new AbortController()
    fetch(url, { signal: abort.signal }).then(
      response => setFound(response.ok),
      () => abort.signal.aborted || setFound(false),
    )
    return () => abort.abort()
  }, [url])

  useEffect(() => {
    const onResize = () => {
      if (frame.current?.contentWindow) keepRoom(frame.current.contentWindow)
    }
    return listen({ resize: onResize, mobilechange: onResize })
  }, [frame])

  if (!mount || found === null) return null
  if (!found) return <div className="site missing">{title} did not load.</div>
  return (
    <iframe
      ref={frame}
      className={`site fade ${loaded ? 'live' : ''}`}
      src={url}
      title={title}
      onLoad={({ currentTarget: { contentWindow } }) => {
        passEscape(contentWindow!)
        keepRoom(contentWindow!)
        setLoaded(true)
        onLoad()
      }}
    />
  )
}
