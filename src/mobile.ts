// mobile = a coarse pointer in portrait, re-evaluated on resize/orientation (a landscape phone — or window — gets the desktop
// layout); ?mobile=1|0 stands in for the pointer test so a desktop window resized to portrait can be checked. html.mobile mirrors it for the CSS.
// The test itself stands in index.html, because the first picture needs it before any module runs.
declare global {
  interface Window {
    // made in index.html
    page: {
      mobile(): boolean
      bars(mobile: boolean): { top: number; bottom: number }
      start(): void
      open: Promise<void>
    }
  }
  interface WindowEventMap {
    mobilechange: Event
  }
}
const detect = window.page.mobile
export let MOBILE = detect()
document.documentElement.classList.toggle('mobile', MOBILE)
addEventListener('resize', () => {
  const m = detect()
  if (m === MOBILE) return
  MOBILE = m
  document.documentElement.classList.toggle('mobile', m)
  dispatchEvent(new Event('mobilechange'))
})
// a phone gets every painting at 2560 px (public/assets/m): the 4K set is 350 MB of textures, and a phone that runs out of
// memory leaves planes empty without an error
const PHONE = MOBILE
export const art = (path: string) => `/assets/${PHONE ? 'm/' : ''}${path}`
