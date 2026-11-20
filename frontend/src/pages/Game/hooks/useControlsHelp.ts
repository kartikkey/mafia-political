/** H toggles the controls help overlay; Esc closes it. While open, all other game keys are swallowed. */
import { useCallback, useEffect, useRef, useState } from 'react'

export const HELP_KEY = 'H'

export function useControlsHelp() {
  const [open, setOpen] = useState(false)
  const openRef = useRef(open)
  openRef.current = open

  useEffect(() => {
    // Capture phase on window runs before every other game key listener, so it can block them.
    const onKey = (e: KeyboardEvent) => {
      if (document.body.dataset.modalOpen) return // leave-confirm popup owns the keyboard
      const tag = (e.target as HTMLElement)?.tagName
      const typing = tag === 'INPUT' || tag === 'TEXTAREA'
      if ((typing || document.body.dataset.taskOpen) && !openRef.current) return
      if (e.key.toUpperCase() === HELP_KEY && !e.repeat && !typing) {
        setOpen((o) => !o)
      } else if (openRef.current && e.key === 'Escape') {
        setOpen(false)
      } else if (!openRef.current) {
        return
      }
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  return { helpOpen: open, toggleHelp: useCallback(() => setOpen((o) => !o), []), closeHelp: useCallback(() => setOpen(false), []) }
}
