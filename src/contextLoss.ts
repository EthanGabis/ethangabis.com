// A phone can take the graphics context away from a page in the background. Everything on the GPU is gone then, so the page
// starts again when somebody looks at it. A context that is lost right after the start would be lost again: no reload.
const MIN_AGE = 10_000 // ms

export function restartOnContextLoss() {
  const restart = () => {
    if (document.visibilityState === 'visible') location.reload()
    else document.addEventListener('visibilitychange', restart, { once: true })
  }
  const onLost = () => {
    if (performance.now() > MIN_AGE) restart()
  }
  addEventListener('webglcontextlost', onLost, true) // the event does not bubble, but it can be captured
}
