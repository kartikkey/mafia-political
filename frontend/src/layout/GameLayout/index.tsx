import { useEffect, type ReactNode } from 'react'
import { WifiOff } from 'lucide-react'
import NewsTicker from 'components/NewsTicker/NewsTicker'
import MuteToggle from 'common/components/MuteToggle'
import { useAppDispatch, useAppSelector } from 'common/hooks/redux'
import { showNotice } from 'slices/game/reducer'
import LeaveGameButton from './LeaveGameButton'
import './GameLayout.scss'

/** App shell for in-match screens: breaking-news bar on top, content below. */
export default function GameLayout({ children }: { children: ReactNode }) {
  const reconnecting = useAppSelector((s) => s.join.reconnecting)
  const state = useAppSelector((s) => s.game.match?.state)
  const notice = useAppSelector((s) => s.game.notice)
  const dispatch = useAppDispatch()
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => dispatch(showNotice(null)), 3500)
    return () => clearTimeout(id)
  }, [notice?.at])
  return (
    <div className="game-layout">
      <div className="game-layout__top">
        <NewsTicker />
        <MuteToggle />
        {state && state !== 'GAME_OVER' && <LeaveGameButton />}
      </div>
      {notice && <div className="game-layout__notice" role="status" key={notice.at} data-testid="player-left-notice">{notice.text}</div>}
      {reconnecting && (
        <div className="game-layout__reconnecting" role="status" data-testid="reconnecting-banner">
          <WifiOff size={16} aria-hidden /> Connection lost — reconnecting. Your seat is held for 30 seconds.
        </div>
      )}
      <main className="game-layout__main">{children}</main>
    </div>
  )
}
