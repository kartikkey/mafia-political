import { X } from 'lucide-react'
import { controlRows } from './ControlsLegend'

/** Centered, large controls reference. Closed by H, Esc, the ✕ or a click outside. */
export default function ControlsHelp({ deep, onClose }: { deep: boolean; onClose: () => void }) {
  return (
    <div className="controls-help" role="dialog" aria-modal="true" aria-label="Controls" onClick={onClose} data-testid="controls-help-overlay">
      <div className="controls-help__panel" onClick={(e) => e.stopPropagation()} data-testid="controls-help-panel">
        <header className="controls-help__head">
          <h2>Controls</h2>
          <button type="button" className="controls-help__close" onClick={onClose} aria-label="Close controls" data-testid="controls-help-close">
            <X size={22} />
          </button>
        </header>
        <ul className="controls-help__list">
          {controlRows(deep).map(([k, v]) => (
            <li key={k}><kbd>{k}</kbd><span>{v}</span></li>
          ))}
        </ul>
        <p className="controls-help__foot">Press <kbd>H</kbd> or <kbd>ESC</kbd> to close</p>
      </div>
    </div>
  )
}
