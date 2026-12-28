import type { ReactNode } from 'react'
import type { Mark } from './dive/config'
import { MIC_URL, PAPER_URL, REPO_URL } from './links'
import { MicLogo } from './mic/MicLogo'
import type { IconName } from './Pill'
import { demo, mic, monitor, plain } from './scenes/marks'
import { AsciiField } from './worlds/AsciiField'
import { DemoWorld } from './worlds/DemoWorld'
import { FilmWorld } from './worlds/FilmWorld'
import { MicWorld } from './worlds/MicWorld'
import { MonitorWorld } from './worlds/MonitorWorld'
import { PageWorld } from './worlds/PageWorld'
import type { Feed, WorldProps } from './worlds/shared'
import './mic/mic.css'

// The projects, left to right in the desert. This list is the only place that knows them: the computers, their places, the names
// behind the dunes, the text, the dots and the links all come from it (src/scenes/field.ts makes the places).
//
// A new project needs a name, a line, a link, two colours and one computer:
//   { id: 'thing', name: 'Thing', line: 'What it is, in a few words.', colors: ['#ffb36b', '#ff4d6d'],
//     links: [{ href: 'https://…', icon: 'out', label: 'thing.com' }],
//     computers: [{ id: 'thing', tag: 'What it does, on its screen.', text: 'Two or three sentences, up close.' }] }
export interface Link {
  href: string
  icon: IconName
  label: string
}
export interface Computer {
  id: string // also a class name, for a style of its own in index.css
  label?: string // the title on its screen: what opens there. Default: Website
  tag: string // one sentence under the title, at most 40 characters: it has three lines
  text: string // the paragraph that appears up close
  logo?: ReactNode // in place of the project's name, up close
  mark?: Mark['paint'] // the project's name in this computer's own style, for when it is chosen
  liveMark?: boolean // characters stream through that name (Mark.live in src/dive/config.ts)
  light?: boolean // its page is bright, so the buttons on it are light too
  live?: boolean // its page moves behind the frosted pane while it stands in the desert (not on a phone)
  early?: boolean // its page loads as soon as the dive into it begins
  background?: (props: { onFrame: Feed; on: boolean }) => ReactNode // a live picture on the pane, behind the words
  world?: (props: WorldProps) => ReactNode // the page behind the glass. Default: the project's name on its colours
}
export interface Project {
  id: string
  name: string
  line: string
  more?: string // a second sentence, where there is room
  colors: [string, string]
  links: Link[] // the first one also floats on the open page
  mark?: Mark['paint'] // the name in the sky, painted its own way
  cap?: number // the height of its capitals, as a fraction of the painting's
  computers: Computer[] // up to three, left to right. The one in front is the first choice
}

export const PROJECTS: Project[] = [
  {
    id: 'engram',
    name: 'Engram',
    colors: ['#7ff3ff', '#9e80ff'],
    mark: plain('Engram', ['#f4f1ff', '#a99bff']),
    line: 'Long-term memory for AI agents.',
    more: 'In July 2026 it scored 36.4% on Microsoft’s RHELM benchmark, above every published system with the same reader model. The best of those scored 33.9%.',
    links: [
      { href: REPO_URL, icon: 'github', label: 'Code' },
      { href: PAPER_URL, icon: 'page', label: 'Paper' },
    ],
    computers: [
      {
        id: 'monitor',
        label: 'Monitor',
        mark: monitor,
        liveMark: true,
        tag: 'A year of memory you can fly through.',
        text: 'The memory of one fictional person. Each week is a sun, its days are planets. Open one and read down to the original record.',
        background: props => <AsciiField {...props} />,
        world: w => <MonitorWorld onFrame={w.onFrame} early={w.calm > 1} />,
      },
      {
        id: 'film',
        label: 'Film',
        tag: 'How an AI agent remembers a year.',
        text: 'The launch film, 106 seconds. Code draws every picture. The memory in it is my own, with the private words covered.',
        world: w => <FilmWorld near={w.diving} arrived={w.arrived} />,
      },
      {
        id: 'demo',
        label: 'Demo',
        mark: demo,
        light: true,
        live: true,
        early: true,
        tag: 'An agent that remembers a whole life.',
        text: 'Ten fictional people, 14 recorded runs. Watch the agent search a year of memory and build a dashboard from what it finds.',
        world: w => <DemoWorld onFrame={w.onFrame} mount={w.calm > 0} on={w.diving} />,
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

// ?projects=6, but not on the public site: the desert with stand-ins after the real projects
if (import.meta.env.MODE !== 'production') {
  const n = Number(new URLSearchParams(globalThis.location?.search).get('projects')) || 0
  const STAND_INS: [string, string, string][] = [
    ['Third', '#ffb36b', '#ff4d6d'],
    ['Fourth', '#b6ff8a', '#12b886'],
    ['Fifth', '#ffe27a', '#ff8a00'],
    ['Sixth', '#ff9ee5', '#a13dff'],
    ['Seventh', '#8affea', '#0077ff'],
    ['Eighth', '#ffffff', '#7a8bb8'],
  ]
  for (const [name, a, b] of STAND_INS.slice(0, Math.max(0, n - PROJECTS.length))) {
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
