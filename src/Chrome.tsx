import type { ReactNode } from 'react'
import { GITHUB_URL, MIC_URL, REPO_URL } from './links'

// The site's own controls, the same three everywhere: links top right in the paintings, a way back bottom left, and inside
// a project one bar above it. The bar has its own row (--bar in index.css), so it never covers the project's controls.
export type Project = 'monitor' | 'demo' | 'mic'
const BAR: Record<Project, { name: string; about: string; href: string; link: string }> = {
  monitor: { name: 'Engram monitor', about: 'the memory of one fictional person', href: REPO_URL, link: 'Code on GitHub' },
  demo: { name: 'Engram demo', about: 'recorded runs, ten fictional people', href: REPO_URL, link: 'Code on GitHub' },
  mic: { name: 'Mic', about: 'Hebrew text to speech', href: MIC_URL, link: 'Open hebrew-tts.com' },
}
const Out = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noopener">{children}<span aria-hidden> ↗</span></a>

export function Links({ on, onProjects }: { on: boolean; onProjects?: () => void }) {
  return (
    <nav className={`links ${on ? 'on' : ''}`} inert={!on}>
      {onProjects && <button onClick={onProjects}>Projects</button>}
      <Out href={GITHUB_URL}>GitHub</Out>
    </nav>
  )
}

export function ProjectBar({ project, onBack }: { project: Project | null; onBack: () => void }) {
  const b = project && BAR[project]
  return (
    <header className={`bar ${b ? 'on' : ''}`} inert={!b}>
      <button onClick={onBack}>← Back</button>
      {b && <p><b>{b.name}</b><span>{b.about}</span></p>}
      {b && <Out href={b.href}>{b.link}</Out>}
    </header>
  )
}
