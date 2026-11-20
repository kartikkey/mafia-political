import { ClipboardList, Ghost, Map as MapIcon, Users, ZoomIn } from 'lucide-react'
import type { RoleAssignment } from '@netagiri/shared'

export type PhoneSheet = 'tasks' | 'players' | 'ghost' | null

interface Props {
  role: RoleAssignment | null
  completed: number
  total: number
  living: number
  ghost: boolean
  zoom: number
  onSheet: (s: PhoneSheet) => void
  onMap: () => void
  onZoom: () => void
}

/** Phone HUD: progress chip + icon buttons that open the panels as sheets. */
export default function PhoneTopBar({ role, completed, total, living, ghost, zoom, onSheet, onMap, onZoom }: Props) {
  const pct = total ? Math.round((completed / total) * 100) : 0
  const deep = role?.faction === 'DEEP_STATE'
  return (
    <div className="phone-bar" data-testid="phone-top-bar">
      <button type="button" className={`phone-bar__chip ${deep ? 'is-deep' : ''}`} onClick={() => onSheet('tasks')} data-testid="phone-progress-chip">
        <span>{deep ? 'AGENT' : 'MP'}</span>
        <span className="phone-bar__bar"><span style={{ width: `${pct}%` }} /></span>
        <span data-testid="phone-progress-text">{pct}%</span>
      </button>
      <div className="phone-bar__icons">
        <button type="button" className="phone-bar__icon" onClick={() => onSheet('tasks')} aria-label="Tasks" data-testid="phone-tasks-btn"><ClipboardList size={18} /></button>
        <button type="button" className="phone-bar__icon" onClick={() => onSheet('players')} aria-label="Players" data-testid="phone-players-btn">
          <Users size={18} /><small>{living}</small>
        </button>
        <button type="button" className="phone-bar__icon" onClick={onMap} aria-label="Map" data-testid="phone-map-btn"><MapIcon size={18} /></button>
        <button type="button" className="phone-bar__icon" onClick={onZoom} aria-label={`Zoom ${zoom === 1 ? 'full map' : `${zoom}x`}`} data-testid="phone-zoom-btn"><ZoomIn size={18} /></button>
        {ghost && <button type="button" className="phone-bar__icon" onClick={() => onSheet('ghost')} aria-label="Ghost chat" data-testid="phone-ghost-chat-btn"><Ghost size={18} /></button>}
      </div>
    </div>
  )
}
