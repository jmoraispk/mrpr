import { useEffect, useState } from 'react'

/** Wide enough for the left column beside the page; narrower, the list lies over it (queue.css). */
const WIDE = '(min-width: 900px)'

const query = () => (typeof matchMedia === 'function' ? matchMedia(WIDE) : null)

/** Whether the window is wide; without matchMedia (tests), it is. */
export function useWide(): boolean {
  const [wide, setWide] = useState(() => query()?.matches ?? true)
  useEffect(() => {
    const media = query()
    if (!media) return
    const update = () => setWide(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return wide
}
