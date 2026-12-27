import { MOBILE } from './mobile'

// iPhone Safari floats its bars over the page, but paints only the document's own flow behind them: a fixed page stops at
// the bars and leaves two dark bands. So on an iPhone the page is really taller than the viewport, by `top` and `bottom`,
// and is held scrolled down by `top`. The scene fills all of it; the controls and the composition keep to the part between.
const IOS = CSS.supports('-webkit-touch-callout', 'none')
const TOP = 64   // the tallest status bar (62 px); more than there is stays out of sight, less would show a gap
export const BLEED = { top: 0, bottom: 0 }

const pin = () => { if (BLEED.top && Math.abs(scrollY - BLEED.top) > 0.5) scrollTo(0, BLEED.top) }
function measure() {
  const bars = IOS && MOBILE ? screen.height - innerHeight : 0, on = bars > 20 && bars < 300, s = document.documentElement
  BLEED.top = on ? Math.min(TOP, bars) : 0; BLEED.bottom = on ? bars - 20 : 0
  s.classList.toggle('bleed', on)
  for (const [k, v] of [['--st', BLEED.top], ['--sb', BLEED.bottom], ['--vis', innerHeight]] as const) if (on) s.style.setProperty(k, `${v}px`); else s.style.removeProperty(k)
  pin()
}
measure()
if (IOS) {
  history.scrollRestoration = 'manual'
  addEventListener('resize', measure); addEventListener('mobilechange', measure); addEventListener('load', pin); addEventListener('pageshow', pin)
  addEventListener('scroll', pin, { passive: true })
  addEventListener('touchmove', e => { if (BLEED.top && e.cancelable) e.preventDefault() }, { passive: false })
}
