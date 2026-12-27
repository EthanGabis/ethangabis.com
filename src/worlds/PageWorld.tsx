import { Pill } from '../Pill'
import type { Project } from '../projects'

// The page of a project that has none of its own here: its name on its colours, and the way to it.
export const PageWorld = ({
  project: { name, line, links },
  arrived,
}: {
  project: Project
  arrived: boolean
}) => (
  <div className={`site page ${arrived ? 'on' : ''}`}>
    <h2>{name}</h2>
    <p>{line}</p>
    <p className="h-links">
      {links.map(link => (
        <Pill key={link.href} href={link.href} icon={link.icon}>
          {link.label}
        </Pill>
      ))}
    </p>
  </div>
)
