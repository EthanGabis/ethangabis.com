// prefers-reduced-motion (or ?reduced=1 to simulate it): one flag for the engines, the app and the CSS (html.reduced)
export const REDUCED =
  matchMedia('(prefers-reduced-motion: reduce)').matches ||
  new URLSearchParams(location.search).has('reduced')
document.documentElement.classList.toggle('reduced', REDUCED)
