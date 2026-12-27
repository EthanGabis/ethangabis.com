// What a real phone loaded, for a build made with VITE_REPORT=1 and served from the workshop's own machine. In any other build it does nothing.
export const report = (what: object) => {
  if (import.meta.env.VITE_REPORT) fetch('/__report', { method: 'POST', body: JSON.stringify(what) }).catch(() => {})
}
