import { HelpCircle } from 'lucide-react'

/** Every control row; shown in the H help overlay. */
export function controlRows(deep: boolean): [string, string][] {
  return [
    ['WASD / Arrows', 'Move'],
    ['E', deep ? 'Use / Cut power' : 'Use'],
    ['SPACE / R', 'Report body'],
    ...(deep ? ([['Q', 'Eliminate'], ['F', 'Leak documents']] as [string, string][]) : []),
    ['ESC', 'Close task'],
    ['Z', 'Zoom in / out'],
    ['M', 'Full map'],
    ['H', 'Show / hide controls'],
  ]
}

/** Bottom-left corner box: a single hint that opens the controls help overlay. */
export default function ControlsLegend({ onHelp }: { onHelp: () => void }) {
  return (
    <aside className="hud hud--legend" aria-label="Controls" data-testid="controls-legend">
      <button className="hud__zoom hud__help-hint" onClick={onHelp} data-testid="controls-help-hint">
        <kbd>H</kbd> <HelpCircle size={14} aria-hidden /> Press H for controls
      </button>
    </aside>
  )
}
