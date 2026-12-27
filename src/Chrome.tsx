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
const Mark = () => <svg viewBox="0 0 16 16" aria-hidden><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8Z" /></svg>
const Arrow = () => <svg viewBox="0 0 16 16" aria-hidden><path fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" d="M5 11 11 5M6 5h5v5" /></svg>
const Page = () => <svg viewBox="0 0 16 16" aria-hidden><path fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" d="M4 1.8h5.2L12.5 5v9.2H4ZM6.3 8h4M6.3 10.8h4" /></svg>
const ICON = { github: Mark, out: Arrow, page: Page }
// every link that leaves the site is the same pill, with a picture of where it goes
export const Out = ({ href, icon, children }: { href: string; icon: keyof typeof ICON; children: ReactNode }) => { const I = ICON[icon]; return <a className="pill" href={href} target="_blank" rel="noopener"><I />{children}</a> }

export function Links({ on, onProjects }: { on: boolean; onProjects?: () => void }) {
  return (
    <nav className={`links ${on ? 'on' : ''}`} inert={!on}>
      {onProjects && <button className="pill" onClick={onProjects}>Projects</button>}
      <Out href={GITHUB_URL} icon="github">GitHub</Out>
    </nav>
  )
}

export function ProjectBar({ project, onBack }: { project: Project | null; onBack: () => void }) {
  const b = project && BAR[project]
  return (
    <header className={`bar ${b ? 'on' : ''}`} inert={!b}>
      <button onClick={onBack}>← Back</button>
      {b && <p><b>{b.name}</b><span>{b.about}</span></p>}
      {b && <Out href={b.href} icon={b.href === REPO_URL ? 'github' : 'out'}>{b.link}</Out>}
    </header>
  )
}
