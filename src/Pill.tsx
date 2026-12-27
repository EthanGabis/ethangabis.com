import type { ReactNode } from 'react'

const GitHub = () => (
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
export const BackArrow = () => (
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
const ICONS = { github: GitHub, out: Arrow, page: Page }
export type IconName = keyof typeof ICONS

// every link that leaves the site is the same pill, with a picture of where it goes
export const Pill = ({ href, icon, children }: { href: string; icon: IconName; children: ReactNode }) => {
  const Icon = ICONS[icon]
  return (
    <a className="pill" href={href} target="_blank" rel="noopener">
      <Icon />
      {children}
    </a>
  )
}
