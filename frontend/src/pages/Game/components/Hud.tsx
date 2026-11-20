import { useState } from 'react'
import { ChevronDown, ChevronRight, ClipboardList, Skull } from 'lucide-react'
import type { DeepStateTask, PublicPlayer, RoleAssignment, TaskInstance } from '@netagiri/shared'
import Badge from 'common/components/Badge'

interface Props {
  role: RoleAssignment | null
  leakedIds: string[]
  tasks: TaskInstance[]
  completed: number
  total: number
  players: PublicPlayer[]
  /** Deep State only: this agent's private sabotage tasks. */
  deepTasks?: DeepStateTask[]
}

/** One circle per unit of frequency; filled (● ✓) from server counts only. */
export function TaskCircles({ done, frequency }: { done: number; frequency: number }) {
  return (
    <span className="task-circles" aria-hidden>
      {Array.from({ length: frequency }, (_, i) => (
        <span key={i} className={`task-circle ${i < done ? 'is-filled' : ''}`}>{i < done ? '✓' : ''}</span>
      ))}
    </span>
  )
}

function TaskRow({ id, label, done, frequency, offline, prefix }: { id: string; label: string; done: number; frequency: number; offline?: boolean; prefix: string }) {
  const finished = done >= frequency
  return (
    <li className={`task-row ${finished ? 'is-done' : ''}`} aria-label={`${label}: ${Math.min(done, frequency)} of ${frequency} done`} data-testid={`${prefix}-${id}`} data-done={done} data-frequency={frequency}>
      <span className="task-row__label">{label}</span>
      <TaskCircles done={done} frequency={frequency} />
      {finished && <span className="task-row__done">Done</span>}
      {offline && !finished && <span className="hud__offline">OFFLINE</span>}
    </li>
  )
}

/** Top-left HUD (Spec §11.1): role, shared progress, Government task circles (+ private Sabotage Operations). */
export default function Hud({ role, leakedIds, tasks, completed, total, players, deepTasks = [] }: Props) {
  const pct = total ? Math.round((completed / total) * 100) : 0
  const deep = role?.faction === 'DEEP_STATE'
  const mates = players.filter((p) => role?.teammateIds.includes(p.id))
  const [open, setOpen] = useState(true)
  const [tab, setTab] = useState<'gov' | 'ops'>('gov')
  const Chevron = open ? ChevronDown : ChevronRight
  const showOps = deep && tab === 'ops'

  return (
    <aside className="hud hud--tasks" data-testid="hud-tasks">
      <div className="hud__role">
        <Badge tone={deep ? 'error' : 'success'}>{deep ? 'Deep State Agent' : 'Government MP'}</Badge>
      </div>
      <h2 className="hud__title"><ClipboardList size={14} aria-hidden /> Government progress</h2>
      <div className="hud__bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="hud__bar-fill" style={{ width: `${pct}%` }} />
      </div>
      <p className="hud__count" data-testid="task-progress-text">{completed}/{total} ({pct}%)</p>

      {deep && mates.length > 0 && (
        <p className="hud__hint">Fellow agents: {mates.map((m) => `${m.name}${m.alive ? '' : ' (down)'}`).join(', ')}</p>
      )}
      {deep && (
        <div className="hud__tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'gov'} className={tab === 'gov' ? 'is-active' : ''} onClick={() => setTab('gov')} data-testid="hud-tab-gov">Government</button>
          <button role="tab" aria-selected={tab === 'ops'} className={`is-ops ${tab === 'ops' ? 'is-active' : ''}`} onClick={() => setTab('ops')} data-testid="hud-tab-ops">
            <Skull size={12} aria-hidden /> Sabotage Ops
          </button>
        </div>
      )}
      <button className="hud__toggle" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="hud-tasks-toggle">
        <Chevron size={14} aria-hidden /> {showOps ? 'Sabotage Operations' : 'Government tasks'} — {open ? 'hide' : 'show'}
      </button>
      {open && !showOps && (
        <ul className="hud__list" data-testid="gov-task-list">
          {tasks.map((t) => (
            <TaskRow key={t.taskId} id={t.taskId} prefix="task-item" label={t.label} done={t.completedCount} frequency={t.frequency} offline={leakedIds.includes(t.taskId)} />
          ))}
        </ul>
      )}
      {open && showOps && (
        <section className="hud__ops" data-testid="deep-task-list">
          <h3 className="hud__ops-head">Sabotage Operations</h3>
          <p className="hud__hint">Private — only you see these. They never count as progress.</p>
          <ul className="hud__list">
            {deepTasks.map((t) => (
              <TaskRow key={t.taskId} id={t.taskId} prefix="deep-task-item" label={t.label} done={t.completedCount} frequency={t.frequency} />
            ))}
          </ul>
        </section>
      )}
    </aside>
  )
}
