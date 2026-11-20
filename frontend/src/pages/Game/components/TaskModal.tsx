import { useEffect, useState } from 'react'
import { type TaskInstance, type TaskPuzzle } from '@netagiri/shared'
import Modal from 'common/components/Modal'
import { useAppDispatch, useAppSelector } from 'common/hooks/redux'
import { completeTask, dismissTask, openTask } from 'slices/game/thunk'
import HoldTask from './minigames/HoldTask'
import FileSort from './minigames/FileSort'
import RestorePower from './minigames/RestorePower'
import { JumlaCatcher, MicSambhalo } from './minigames/FallingGames'
import { AllianceJodo, ManifestoStamp } from './minigames/GridGames'

const INSTRUCTIONS: Record<TaskPuzzle['type'], string> = {
  HOLD: 'Stay at the station while the paperwork processes.',
  FILE_SORT: 'Drag each file into its folder — or click a file, then a folder.',
  RESTORE_POWER: 'Click a terminal on the left, then the matching one on the right.',
  JUMLA_CATCHER: 'Catch the real promises with the basket (mouse, ←/→ or A/D). Dodge the jumlas.',
  ALLIANCE_JODO: 'Drag one unbroken path through all three party symbols, around the blocked cells.',
  MIC_SAMBHALO: 'Tap the falling mics. Avoid the chappals and tomatoes.',
  MANIFESTO_STAMP: 'Drag each stamp onto its promise — or click a stamp, then a box.',
}

/** Mini-game modal over the map (Spec §6.5). Esc / ✕ closes; closes itself on meeting/death. */
export default function TaskModal(_: { tasks: TaskInstance[] }) {
  const dispatch = useAppDispatch()
  const { activeTaskId, activePuzzle, activeToken, activeTitle, taskError, taskBusy } = useAppSelector((s) => s.game)
  const [timedOut, setTimedOut] = useState(false)
  // While a mini-game is open, map shortcuts (M / Z / H) are ignored.
  useEffect(() => {
    document.body.dataset.taskOpen = activeTaskId ? '1' : ''
    return () => void (document.body.dataset.taskOpen = '')
  }, [activeTaskId])
  useEffect(() => {
    if (!timedOut) return
    const id = setTimeout(() => setTimedOut(false), 2500)
    return () => clearTimeout(id)
  }, [timedOut, activeToken])
  if (!activeTaskId || !activePuzzle || !activeToken) return null

  const submit = (payload: unknown) => dispatch(completeTask({ taskId: activeTaskId, token: activeToken, payload }))
  const common = { error: taskError, busy: taskBusy, onSubmit: submit }
  // Timeout: no penalty — a fresh puzzle + token from the server.
  const expire = () => {
    setTimedOut(true)
    dispatch(openTask(activeTaskId))
  }

  return (
    <Modal title={activeTitle ?? 'Task'} onClose={() => dispatch(dismissTask())}>
      <div className="task-modal" data-testid="task-modal" data-puzzle-type={activePuzzle.type} key={activeToken}>
        <TaskTimer durationMs={activePuzzle.durationMs} onExpire={expire} />
        {timedOut && <p className="task-modal__error" role="alert" data-testid="task-timeout">Time's up — Try again</p>}
        <p className="task-modal__hint">{INSTRUCTIONS[activePuzzle.type]}</p>
        {activePuzzle.type === 'HOLD' && <HoldTask puzzle={activePuzzle} {...common} />}
        {activePuzzle.type === 'FILE_SORT' && <FileSort puzzle={activePuzzle} {...common} />}
        {activePuzzle.type === 'RESTORE_POWER' && <RestorePower puzzle={activePuzzle} {...common} />}
        {activePuzzle.type === 'JUMLA_CATCHER' && <JumlaCatcher puzzle={activePuzzle} {...common} />}
        {activePuzzle.type === 'MIC_SAMBHALO' && <MicSambhalo puzzle={activePuzzle} {...common} />}
        {activePuzzle.type === 'ALLIANCE_JODO' && <AllianceJodo puzzle={activePuzzle} {...common} />}
        {activePuzzle.type === 'MANIFESTO_STAMP' && <ManifestoStamp puzzle={activePuzzle} {...common} />}
        {taskError && <p className="task-modal__error" role="alert" data-testid="task-error">{taskError}</p>}
      </div>
    </Modal>
  )
}

/** Per-game countdown (server enforces durationMs + grace). Remounts per attempt via the parent key. */
function TaskTimer({ durationMs, onExpire }: { durationMs: number; onExpire: () => void }) {
  const limit = durationMs
  const [start] = useState(() => Date.now())
  const [left, setLeft] = useState<number>(limit)
  useEffect(() => {
    const id = setInterval(() => {
      const rest = limit - (Date.now() - start)
      setLeft(Math.max(0, rest))
      if (rest <= 0) {
        clearInterval(id)
        onExpire()
      }
    }, 200)
    return () => clearInterval(id)
  }, [])
  const secs = Math.ceil(left / 1000)
  return (
    <div className={`task-timer ${secs <= 5 ? 'is-low' : ''}`} role="timer" aria-label={`${secs} seconds left`} data-testid="task-timer">
      <span className="task-timer__bar"><span style={{ width: `${(left / limit) * 100}%` }} /></span>
      <span data-testid="task-timer-seconds">{secs}s</span>
    </div>
  )
}
