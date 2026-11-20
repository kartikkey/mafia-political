import { useEffect, useState } from 'react'

/** Phone layout: narrow screens, or short touch screens held sideways. Keep in sync with SCSS `@media` blocks. */
export const PHONE_QUERY = '(max-width: 767px), (max-height: 500px) and (pointer: coarse)'
export const TOUCH_QUERY = '(pointer: coarse)'

export function useMedia(query: string) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setMatch(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return match
}

export const useIsPhone = () => useMedia(PHONE_QUERY)
export const useIsTouch = () => useMedia(TOUCH_QUERY)
