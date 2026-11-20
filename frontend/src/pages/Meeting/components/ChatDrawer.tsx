import { useEffect, useState } from 'react'
import { MessageSquare } from 'lucide-react'
import type { PublicPlayer } from '@netagiri/shared'
import { useAppSelector } from 'common/hooks/redux'
import Sheet from 'common/components/Sheet'
import ChatPanel from './ChatPanel'

/** Phone meeting chat: a button with an unread count that slides the chat up from the bottom. */
export default function ChatDrawer({ players, canChat, alive }: { players: PublicPlayer[]; canChat: boolean; alive: boolean }) {
  const count = useAppSelector((s) => (alive ? s.meeting.chat.length : s.game.ghostChat.length))
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(count)
  useEffect(() => {
    if (open) setSeen(count)
  }, [open, count])
  const unread = Math.max(0, count - seen)

  return (
    <>
      <button type="button" className="chat-drawer__btn" onClick={() => setOpen(true)} data-testid="chat-drawer-btn">
        <MessageSquare size={18} aria-hidden /> {alive ? 'Debate' : 'Ghosts'}
        {unread > 0 && <span className="chat-drawer__unread" data-testid="chat-drawer-unread">{unread}</span>}
      </button>
      {open && (
        <Sheet title={alive ? 'Debate' : 'Ghost whispers'} onClose={() => setOpen(false)} testid="chat-drawer">
          <ChatPanel players={players} alive={alive} canChat={canChat} />
        </Sheet>
      )}
    </>
  )
}
