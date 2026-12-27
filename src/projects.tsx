import type { ReactNode } from 'react'
import { MIC_URL, PAPER_URL, REPO_URL } from './links'
import type { Mark } from './dive/config'
import { MicLogo } from './mic/MicLogo'
import { demo, mic, monitor, plain } from './scenes/marks'
import { DemoWorld } from './worlds/DemoWorld'
import { MicWorld } from './worlds/MicWorld'
import { MonitorWorld } from './worlds/MonitorWorld'
import { PageWorld } from './worlds/PageWorld'
import type { WorldProps } from './worlds/shared'
import './mic/mic-background.css' // the MIC pill

// The projects, left to right in the desert. This list is the only place that knows them: the computers, their places, the names
// behind the dunes, the text, the dots and the links all come from it (src/scenes/field.ts makes the places).
//
// A new project needs a name, a line, a link, two colours and one computer:
//   { id: 'thing', name: 'Thing', line: 'What it is, in a few words.', colors: ['#ffb36b', '#ff4d6d'],
//     links: [{ href: 'https://…', icon: 'out', label: 'thing.com' }],
//     computers: [{ id: 'thing', tag: 'What it does, on its screen.', text: 'Two or three sentences, up close.' }] }
export type Link = { href: string; icon: 'github' | 'out' | 'page'; label: string }
export interface Computer {
  id: string // also its class name: .pane, .cover and .glow can have a style of their own in index.css
  label?: string // the title on its screen: what opens there. Default: Website
  tag: string
  text: string // under the title: one sentence (40 characters at most: three lines), and the paragraph that appears up close
  logo?: ReactNode // in place of the name, up close
  mark?: Mark['paint'] // the project's name in this computer's own style: it changes to that when this one is chosen
  light?: boolean // a bright page: the floating buttons on it turn light
  live?: boolean // its page moves behind the frosted pane while it stands in the desert (not on a phone)
  world?: (w: WorldProps) => ReactNode // what is behind the glass; default: a page in the project's colours with its first link
}
export interface Project {
  id: string
  name: string
  line: string
  more?: string // more: a second sentence, where there is room
  colors: [string, string]
  links: Link[] // the first one also floats on the opened page
  mark?: Mark['paint']
  cap?: number // the name in the sky, painted its own way; cap: the height of its capitals, a fraction of the painting's
  computers: Computer[] // one, or two side by side. The last one is the first choice
}

export const PROJECTS: Project[] = [
  {
    id: 'engram',
    name: 'Engram',
    colors: ['#7ff3ff', '#9e80ff'],
    mark: plain('Engram', ['#f4f1ff', '#a99bff']),
    line: 'Long-term memory for AI agents.',
    more: 'On Microsoft’s RHELM benchmark it scores 36.4%. The full history in context scores 33.9%, and the next best memory system 33.6%.',
    links: [
      { href: REPO_URL, icon: 'github', label: 'Code' },
      { href: PAPER_URL, icon: 'page', label: 'Paper' },
    ],
    computers: [
      {
        id: 'monitor',
        label: 'Monitor',
        mark: monitor,
        tag: 'A year of memory you can fly through.',
        text: 'The memory of one fictional person. Each week is a sun, its days are planets. Open one and read down to the original record.',
        world: w => <MonitorWorld onFrame={w.onFrame} early={w.calm > 1} arrived={w.arrived} />,
      },
      {
        id: 'demo',
        label: 'Demo',
        mark: demo,
        light: true,
        live: true,
        tag: 'An agent that remembers a whole life.',
        text: 'Ten fictional people, 14 recorded runs. Watch the agent search a year of memory and build a dashboard from what it finds.',
        world: w => <DemoWorld onFrame={w.onFrame} mount={w.calm > 0} awake={w.awake} on={w.diving} />,
      },
    ],
  },
  {
    id: 'mic',
    name: 'Mic',
    colors: ['#96c3ff', '#2563eb'],
    mark: mic,
    cap: 0.12,
    line: 'A Hebrew text-to-speech platform.',
    more: 'It chains four AI models for natural speech.',
    links: [{ href: MIC_URL, icon: 'out', label: 'hebrew-tts.com' }],
    computers: [
      {
        id: 'mic',
        light: true,
        tag: 'Hebrew speech that knows the vowels.',
        logo: <MicLogo />,
        text: 'Hebrew has no written vowels, so machines mispronounce it. Mic resolves each word’s sound. Wrong one? Click it, say it.',
        world: w => <MicWorld onFrame={w.onFrame} arrived={w.arrived} />,
      },
    ],
  },
]

// ?projects=6 in a development build: the desert as it will be, with stand-ins after the real ones
if (import.meta.env.DEV || import.meta.env.VITE_REPORT) {
  const n = Number(new URLSearchParams(location.search).get('projects')) || 0
  const TRY: [string, string, string][] = [
    ['Third', '#ffb36b', '#ff4d6d'],
    ['Fourth', '#b6ff8a', '#12b886'],
    ['Fifth', '#ffe27a', '#ff8a00'],
    ['Sixth', '#ff9ee5', '#a13dff'],
    ['Seventh', '#8affea', '#0077ff'],
    ['Eighth', '#ffffff', '#7a8bb8'],
  ]
  for (const [name, a, b] of TRY.slice(0, Math.max(0, n - PROJECTS.length))) {
    const id = name.toLowerCase()
    PROJECTS.push({
      id,
      name,
      colors: [a, b],
      line: `The ${id} project, in one line.`,
      links: [{ href: 'https://example.com', icon: 'out', label: 'example.com' }],
      computers: [
        {
          id,
          tag: 'What it does, in one sentence.',
          text: 'A stand-in. The real project brings its own sentences, its own page and its own colours.',
        },
      ],
    })
  }
}

export const labelOf = (c: Computer) => c.label ?? 'Website'
export const nameOf = (p: Project): Mark['paint'] => p.mark ?? plain(p.name, p.colors)
export const defaultWorld = (p: Project) => (w: WorldProps) => <PageWorld project={p} arrived={w.arrived} />
