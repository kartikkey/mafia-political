import { HelpCircle, Map as MapIcon, ZoomIn } from 'lucide-react'

/** Every control row; shared by the corner legend and the H help overlay. */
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

/** Bottom-left controls legend (Board 1 & 2). Space is the primary Report key (Spec §3.1). */
export default function ControlsLegend({ deep, zoom, onZoom, onMap, onHelp }: { deep: boolean; zoom: number; onZoom: () => void; onMap: () => void; onHelp: () => void }) {
  const rows = controlRows(deep).filter(([k]) => !['Z', 'M', 'H'].includes(k))
  return (
    <aside className="hud hud--legend" aria-label="Controls" data-testid="controls-legend">
      {rows.map(([k, v]) => (
        <p key={k}><kbd>{k}</kbd> {v}</p>
      ))}
      <button className="hud__zoom" onClick={onZoom} data-testid="zoom-toggle">
        <kbd>Z</kbd> <ZoomIn size={14} aria-hidden /> Zoom {zoom === 1 ? 'full map' : `${zoom}×`}
      </button>
      <button className="hud__zoom" onClick={onMap} data-testid="map-toggle">
        <kbd>M</kbd> <MapIcon size={14} aria-hidden /> Map
      </button>
      <button className="hud__zoom hud__help-hint" onClick={onHelp} data-testid="controls-help-hint">
        <kbd>H</kbd> <HelpCircle size={14} aria-hidden /> Press H for controls
      </button>
    </aside>
  )
}
