import { useRef, type ReactNode } from 'react'
import { GITHUB_URL } from './links'
import { HOME, seat } from './scenes/field'

// The site's own controls, the same pills everywhere: links top right in the paintings, a way back bottom left. Inside a
// project they float on the project itself, one at each end of its top row; the project keeps room for them (INSETS).
const Mark = () => (
  <svg viewBox="0 0 16 16" aria-hidden>
    <path
      fill="currentColor"
      d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8Z"
    />
  </svg>
)
const Arrow = () => (
  <svg viewBox="0 0 16 16" aria-hidden>
    <path
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M5 11 11 5M6 5h5v5"
    />
  </svg>
)
export const Left = () => (
  <svg viewBox="0 0 16 16" aria-hidden>
    <path
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M13 8H3.5M7.5 4l-4 4 4 4"
    />
  </svg>
)
const Page = () => (
  <svg viewBox="0 0 16 16" aria-hidden>
    <path
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M4 1.8h5.2L12.5 5v9.2H4ZM6.3 8h4M6.3 10.8h4"
    />
  </svg>
)
const ICON = { github: Mark, out: Arrow, page: Page }
// every link that leaves the site is the same pill, with a picture of where it goes
export const Out = ({
  href,
  icon,
  children,
}: {
  href: string
  icon: keyof typeof ICON
  children: ReactNode
}) => {
  const I = ICON[icon]
  return (
    <a className="pill" href={href} target="_blank" rel="noopener">
      <I />
      {children}
    </a>
  )
}

export function Links({ on, small, onProjects }: { on: boolean; small?: boolean; onProjects?: () => void }) {
  return (
    <nav className={`links ${on ? 'on' : ''} ${small ? 'small' : ''}`} inert={!on}>
      {onProjects && (
        <button className="pill" onClick={onProjects}>
          Projects
        </button>
      )}
      <Out href={GITHUB_URL} icon="github">
        <span>GitHub</span>
      </Out>
    </nav>
  )
}

// `project`: the computer that is open
export function ProjectBar({ project, onBack }: { project: string | null; onBack: () => void }) {
  const last = useRef(HOME)
  if (project) last.current = project // it fades out in the colours it had
  const {
    c,
    project: {
      links: [o],
    },
  } = seat(last.current)
  return (
    <nav className={`bar ${c.light ? 'light' : ''} ${project ? 'on' : ''}`} inert={!project}>
      <button className="pill" onClick={onBack} aria-label="Back">
        <Left />
        <span>Back</span>
      </button>
      <Out href={o.href} icon={o.icon}>
        <span>{o.icon === 'github' ? 'GitHub' : o.label}</span>
      </Out>
    </nav>
  )
}
