// index.html makes this before any module runs
window.page = {
  mobile: () => false,
  bars: () => ({ top: 0, bottom: 0 }),
  start: () => {},
  open: Promise.resolve(),
}
