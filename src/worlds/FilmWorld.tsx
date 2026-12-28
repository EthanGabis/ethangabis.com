import { useEffect, useRef, useState } from 'react'
import { REDUCED } from '../reduced'

const SRC = '/film/engram'

// The launch film. It loads on the way in, plays on arrival and stops on the way out. A browser that has seen no click yet
// allows no sound: then the film starts silent with its captions, and a button starts it again with sound.
export function FilmWorld({ near, arrived }: { near: boolean; arrived: boolean }) {
  const video = useRef<HTMLVideoElement>(null)
  const [wanted, setWanted] = useState(false)
  const [started, setStarted] = useState(false)
  const [silent, setSilent] = useState(false)
  if (near && !wanted) setWanted(true)

  const captions = (on: boolean) => {
    for (const track of video.current!.textTracks) track.mode = on ? 'showing' : 'disabled'
  }
  useEffect(() => {
    const film = video.current!
    if (!arrived) return film.pause()
    if (REDUCED) return
    let here = true
    film.play().catch(() => {
      if (!here) return
      film.muted = true
      captions(true)
      setSilent(true)
      film.play().catch(() => {}) // a phone that saves power: the button starts it
    })
    return () => {
      here = false
    }
  }, [arrived])

  const playWithSound = () => {
    const film = video.current!
    film.muted = false
    film.currentTime = 0
    captions(false)
    setSilent(false)
    void film.play()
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
          <source src={`${SRC}.av1.mp4`} type='video/mp4; codecs="av01.0.12M.10, mp4a.40.2"' />
          <source src={`${SRC}.mp4`} type="video/mp4" />
          <track kind="captions" src={`${SRC}.vtt`} srcLang="en" label="English" />
        </video>
        <img className={started ? 'off' : ''} src="/film/poster.webp" alt="" />
      </div>
      {silent && (
        <button className="pill" onClick={playWithSound}>
          Play with sound
        </button>
      )}
      <p className="film-note">Turn your phone for a larger picture.</p>
    </div>
  )
}
