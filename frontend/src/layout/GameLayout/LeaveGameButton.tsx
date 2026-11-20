import { useEffect, useState } from 'react'
import { DoorOpen } from 'lucide-react'
import { useAppDispatch } from 'common/hooks/redux'
import PixelButton from 'common/components/PixelButton'
import { leaveRoom } from 'slices/join/thunk'

/** Compact top-bar exit with a confirmation popup (Esc / Cancel closes it). */
export default function LeaveGameButton() {
  const dispatch = useAppDispatch()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    document.body.dataset.modalOpen = '1'
    // Capture phase: game keys (movement, E, M, H…) never reach the game while the popup is up.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      document.body.dataset.modalOpen = ''
    }
  }, [open])

  return (
    <>
      <button type="button" className="leave-btn" onClick={(e) => { e.currentTarget.blur(); setOpen(true) }} aria-label="Leave game" title="Leave game" data-testid="leave-game-btn">
        <DoorOpen size={16} aria-hidden /> <span>Leave</span>
      </button>
      {open && (
        <div className="leave-confirm" role="dialog" aria-modal="true" aria-labelledby="leave-confirm-title" onClick={() => setOpen(false)} data-testid="leave-confirm">
          <div className="leave-confirm__panel" onClick={(e) => e.stopPropagation()}>
            <p id="leave-confirm-title" className="leave-confirm__text">Are you sure you want to leave the game?</p>
            <div className="leave-confirm__actions">
              <PixelButton variant="ghost" onClick={() => setOpen(false)} data-testid="leave-cancel-btn">Cancel</PixelButton>
              <PixelButton variant="danger" onClick={() => dispatch(leaveRoom())} data-testid="leave-confirm-btn">Leave</PixelButton>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
