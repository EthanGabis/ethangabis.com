import { useRef } from 'react'
import { GITHUB_URL } from './links'
import { BackArrow, Pill } from './Pill'
import { HOME, seat } from './scenes/field'

// The site's own controls. In a painting: links at the top right and a way back at the top left. On an open project they
// float on its page, one at each end of the top row, and the page keeps room for them (keepRoom in worlds/shared.ts).
export function Links({ on, small, onProjects }: { on: boolean; small?: boolean; onProjects?: () => void }) {
  return (
    <nav className={`links ${on ? 'on' : ''} ${small ? 'small' : ''}`} inert={!on}>
      {onProjects && (
        <button className="pill" onClick={onProjects}>
          Projects
        </button>
      )}
      <Pill href={GITHUB_URL} icon="github">
        <span>GitHub</span>
      </Pill>
    </nav>
  )
}

// `project`: the computer that is open
export function ProjectBar({ project, onBack }: { project: string | null; onBack: () => void }) {
  const last = useRef(HOME)
  if (project) last.current = project // it fades out in the colours it had
  const { c: computer, project: owner } = seat(last.current)
  const [link] = owner.links
  return (
    <nav className={`bar ${computer.light ? 'light' : ''} ${project ? 'on' : ''}`} inert={!project}>
      <button className="pill" onClick={onBack} aria-label="Back">
        <BackArrow />
        <span>Back</span>
      </button>
      <Pill href={link.href} icon={link.icon}>
        <span>{link.icon === 'github' ? 'GitHub' : link.label}</span>
      </Pill>
    </nav>
  )
}
