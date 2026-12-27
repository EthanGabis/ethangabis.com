type Handlers = { [K in keyof WindowEventMap]?: (event: WindowEventMap[K]) => void }

// Adds passive listeners to the window, and returns the function that removes them all: the shape of a React effect.
export function listen(handlers: Handlers): () => void {
  const abort = new AbortController()
  for (const [type, handler] of Object.entries(handlers))
    addEventListener(type, handler as EventListener, { passive: true, signal: abort.signal })
  return () => abort.abort()
}
