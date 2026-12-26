// mobile = a coarse pointer in portrait, re-evaluated on resize/orientation (a landscape phone — or window — gets the desktop
// layout); ?mobile=1|0 stands in for the pointer test so a desktop window resized to portrait can be checked. html.mobile mirrors it for the CSS.
const force = new URLSearchParams(location.search).get('mobile')
const detect = () => (force != null ? force === '1' : matchMedia('(pointer: coarse)').matches) && innerWidth < innerHeight
export let MOBILE = detect()
document.documentElement.classList.toggle('mobile', MOBILE)
addEventListener('resize', () => {
  const m = detect(); if (m === MOBILE) return
  MOBILE = m; document.documentElement.classList.toggle('mobile', m); dispatchEvent(new Event('mobilechange'))
})
