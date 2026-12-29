import { useEffect, useRef, useState } from 'react'
import { MOBILE } from '../mobile'
import { REDUCED } from '../reduced'

const SRC = '/film/engram'
const PATIENCE = 5000 // ms for the sharp copy to start, then the plain one takes its place

// The launch film. It loads on the way in, plays on arrival and stops on the way out. A browser that has seen no click yet
// allows no sound: then the film starts silent with its captions, and a button starts it again with sound. A film that does
// not run by itself, for any reason, always has a button that starts the plain copy, the one that plays everywhere.
export function FilmWorld({ near, arrived }: { near: boolean; arrived: boolean }) {
  const video = useRef<HTMLVideoElement>(null)
  const [wanted, setWanted] = useState(false)
  const [started, setStarted] = useState(false)
  const [silent, setSilent] = useState(false)
  if (near && !wanted) setWanted(true)

  const captions = (on: boolean) => {
    for (const track of video.current!.textTracks) track.mode = on ? 'showing' : 'disabled'
  }
  const takePlainCopy = () => {
    if (!video.current!.currentSrc.endsWith(`${SRC}.mp4`)) video.current!.src = `${SRC}.mp4`
  }
  useEffect(() => {
    const film = video.current!
    if (!arrived) return film.pause()
    if (REDUCED) return
    let here = true
    const late = setTimeout(() => {
      if (film.paused || film.currentTime > 0) return
      takePlainCopy()
      film.play().catch(() => {})
    }, PATIENCE)
    film.play().catch(() => {
      if (!here) return
      film.muted = true
      captions(true)
      setSilent(true)
      film.play().catch(() => {}) // a phone that saves power: the button starts it
    })
    return () => {
      here = false
      clearTimeout(late)
    }
  }, [arrived])

  const playWithSound = () => {
    const film = video.current!
    if (!started) takePlainCopy()
    film.muted = false
    film.currentTime = 0
    captions(false)
    setSilent(false)
    film.play().catch(() => {})
  }

  return (
    <div className="site film">
      <div className="film-box">
        <video
          ref={video}
          controls={arrived}
          playsInline
          preload={wanted ? 'auto' : 'none'}
          onPlaying={() => setStarted(true)}
          onVolumeChange={ev => ev.currentTarget.muted || setSilent(false)}
        >
          {!MOBILE && <source src={`${SRC}.av1.mp4`} type='video/mp4; codecs="av01.0.12M.10, mp4a.40.2"' />}
          <source src={`${SRC}.mp4`} type="video/mp4" />
          <track kind="captions" src={`${SRC}.vtt`} srcLang="en" label="English" />
        </video>
        <img className={started ? 'off' : ''} src="/film/poster.webp" alt="" />
      </div>
      {arrived && (silent || !started) && (
        <button className={`pill ${started ? '' : 'late'}`} onClick={playWithSound}>
          {started ? 'Play with sound' : 'Play the film'}
        </button>
      )}
      <p className="film-note">Turn your phone for a larger picture.</p>
    </div>
  )
}
