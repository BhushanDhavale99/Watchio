import { useEffect, useRef, useState } from 'react'

export function useInViewOnce(rootMargin = '700px') {
  const ref = useRef(null)
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined')

  useEffect(() => {
    if (seen || !ref.current) return undefined
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(true)
      return undefined
    }
    let obs
    try {
      obs = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setSeen(true)
            obs.disconnect()
          }
        },
        { rootMargin }
      )
      obs.observe(ref.current)
    } catch {
      setSeen(true)
      return undefined
    }
    return () => obs.disconnect()
  }, [seen, rootMargin])

  return [ref, seen]
}
