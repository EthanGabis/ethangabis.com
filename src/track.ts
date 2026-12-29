import type { PostHog } from 'posthog-js/dist/module.slim.no-external'

// Counts visits, opened projects and how the film runs, in PostHog. No cookies, no stored id, no recordings: each page load
// is a new unknown visitor. The key is public, it can only send. Copies of the site on other addresses send nothing.
const KEY = 'phc_CvYvQ6j4qRJ4vLBdVALpuMURQAjkUqBvkoxFwJgXgu5j'
const ON = /^(www\.)?ethangabis\.com$/.test(location.hostname)

type Facts = Record<string, string | number | boolean>
let posthog: PostHog | null = null
let early: [string, Facts][] = []

export function track(event: string, facts: Facts = {}) {
  if (posthog) posthog.capture(event, facts)
  else if (ON) early.push([event, facts])
}

// Called after the opening has played, because loading a library during it costs frames.
let started = false
export async function startTracking() {
  if (!ON || started) return
  started = true
  try {
    const { default: library } = await import('posthog-js/dist/module.slim.no-external')
    library.init(KEY, {
      api_host: 'https://eu.i.posthog.com',
      defaults: '2026-08-30',
      persistence: 'memory',
      person_profiles: 'never',
      disable_session_recording: true,
      disable_surveys: true,
      advanced_disable_flags: true,
    })
    posthog = library
    for (const [event, facts] of early) library.capture(event, facts)
    early = []
  } catch {
    // blocked or offline: the site does not need it
  }
}

if (ON) {
  setTimeout(startTracking, 8000) // also when the opening never comes
  addEventListener('error', ev => track('site_error', { message: ev.message }))
  addEventListener('click', ev => {
    const link = (ev.target as Element).closest?.('a')
    if (link) track('link_opened', { url: link.href })
  })
}
