import React from 'react';
import type { ActiveAeroMode } from './Regulation2026Overlay';
import { TYRE_COMPOUND_META, type TyreCompound } from '../carLiveryGenerator';

interface CarViewportControlsProps {
  isAutoRotating: boolean;
  onToggleAutoRotate: () => void;
  onResetCamera: () => void;
  showAero: boolean;
  onToggleAero: () => void;
  is2026Era: boolean;
  activeAeroMode: ActiveAeroMode;
  onToggleActiveAeroMode: () => void;
  showHotspots?: boolean;
  onToggleHotspots?: () => void;
  showTyreSelector?: boolean;
  tyreCompound?: TyreCompound;
  onSelectTyreCompound?: (compound: TyreCompound) => void;
}

export const CarViewportControls: React.FC<CarViewportControlsProps> = ({
  isAutoRotating,
  onToggleAutoRotate,
  onResetCamera,
  showAero,
  onToggleAero,
  is2026Era,
  activeAeroMode,
  onToggleActiveAeroMode,
  showHotspots = false,
  onToggleHotspots,
  showTyreSelector = false,
  tyreCompound = 'soft',
  onSelectTyreCompound,
}) => {
  const compounds: TyreCompound[] = ['soft', 'medium', 'hard', 'inter', 'wet'];
  return (
    <div
      role="region"
      aria-label="3D Viewport Controls"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-white/10 bg-[#11151E]/90 p-2 backdrop-blur-md font-mono text-xs text-white shadow-xl"
    >
      <button
        type="button"
        onClick={onResetCamera}
        className="camera-reset-btn rounded border border-white/10 bg-white/5 px-2.5 py-1 text-[#8494AB] hover:text-white hover:bg-white/10 transition-colors"
        title="Recenter Camera (3/4 Studio View)"
        aria-label="Recenter Camera view"
      >
        ↺ RECENTER
      </button>

      <button
        type="button"
        onClick={onToggleAutoRotate}
        className={`rounded border px-2.5 py-1 transition-colors ${
          isAutoRotating
            ? 'border-emerald-500/40 bg-emerald-500/20 text-emerald-300 font-bold'
            : 'border-white/10 bg-white/5 text-[#8494AB] hover:text-white'
        }`}
        aria-pressed={isAutoRotating}
        title="Toggle Auto-Rotation"
      >
        {isAutoRotating ? '⏸ ROTATE: ON' : '▶ ROTATE: OFF'}
      </button>

      <button
        type="button"
        onClick={onToggleAero}
        className={`aero-toggle-btn rounded border px-2.5 py-1 transition-colors ${
          showAero
            ? 'border-[#00D2FF]/50 bg-[#00D2FF]/20 text-[#00D2FF] font-bold'
            : 'border-white/10 bg-white/5 text-[#8494AB] hover:text-white'
        }`}
        aria-pressed={showAero}
        title="Toggle Aerodynamic Particle Streamline Simulation"
      >
        💨 AERO FLOW: {showAero ? 'ACTIVE' : 'OFF'}
      </button>

      {onToggleHotspots && (
        <button
          type="button"
          onClick={onToggleHotspots}
          className={`rounded border px-2.5 py-1 transition-colors ${
            showHotspots
              ? 'border-[#E10600]/50 bg-[#E10600]/20 text-white font-bold'
              : 'border-white/10 bg-white/5 text-[#8494AB] hover:text-white'
          }`}
          aria-pressed={showHotspots}
          title="Toggle Anatomy Hotspot Pins"
        >
          📍 HOTSPOTS: {showHotspots ? 'ON' : 'OFF'}
        </button>
      )}

      {showTyreSelector && onSelectTyreCompound && (
        <div role="group" aria-label="Tyre Compound Selector" className="inline-flex items-center gap-1 rounded border border-white/10 bg-black/30 p-0.5">
          {compounds.map((comp) => {
            const meta = TYRE_COMPOUND_META[comp];
            const active = tyreCompound === comp;
            return (
              <button
                key={comp}
                type="button"
                onClick={() => onSelectTyreCompound(comp)}
                aria-pressed={active}
                aria-label={`Tyre compound: ${meta.label}`}
                title={meta.label}
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-bold transition-colors ${
                  active ? 'bg-white/15 text-white' : 'text-[#8494AB] hover:text-white'
                }`}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: meta.color }} />
                <span>{meta.short}</span>
              </button>
            );
          })}
        </div>
      )}

      {is2026Era && (
        <button
          type="button"
          onClick={onToggleActiveAeroMode}
          aria-label="Toggle Active Aero Mode"
          className={`rounded border px-2.5 py-1 font-bold transition-colors ${
            activeAeroMode === 'straight'
              ? 'border-cyan-400 bg-cyan-500/20 text-cyan-300'
              : 'border-amber-400 bg-amber-500/20 text-amber-300'
          }`}
          title="Toggle 2026 Active Aero Wing Mode"
        >
          {activeAeroMode === 'straight'
            ? 'WING: X-MODE (LOW DRAG)'
            : 'WING: Z-MODE (DOWNFORCE)'}
        </button>
      )}
    </div>
  );
};
