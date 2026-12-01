import React from 'react';

export type CameraMode = 'overview' | 'chase_a' | 'chase_b' | 'split' | 'free';
export type TrackRibbonMode = 'sectors' | 'dominance' | 'speed' | 'elevation';
export type SpeedUnit = 'kmh' | 'mph';

export interface TelemetryChannelVisibility {
  speed: boolean;
  delta: boolean;
  pedals: boolean;
  gear: boolean;
}

export interface TelemetryCustomizerBarProps {
  cameraMode: CameraMode;
  onCameraModeChange: (mode: CameraMode) => void;
  trackMode: TrackRibbonMode;
  onTrackModeChange: (mode: TrackRibbonMode) => void;
  elevationExaggeration: number;
  onElevationExaggerationChange: (scale: number) => void;
  showCorners: boolean;
  onToggleCorners: () => void;
  speedUnit: SpeedUnit;
  onSpeedUnitChange: (unit: SpeedUnit) => void;
  visibleChannels: TelemetryChannelVisibility;
  onToggleChannel: (channel: keyof TelemetryChannelVisibility) => void;
  driverACode: string;
  driverBCode: string;
  colorA: string;
  colorB: string;
  defaultColorA: string;
  defaultColorB: string;
  onColorAChange: (color: string) => void;
  onColorBChange: (color: string) => void;
  onResetColors: () => void;
}

const CAMERA_MODES: ReadonlyArray<{ id: CameraMode; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'chase_a', label: 'Chase A' },
  { id: 'chase_b', label: 'Chase B' },
  { id: 'split', label: 'Split Focus' },
  { id: 'free', label: 'Free Orbit' },
];

const TRACK_MODES: ReadonlyArray<{ id: TrackRibbonMode; label: string }> = [
  { id: 'sectors', label: 'Sectors' },
  { id: 'dominance', label: 'Dominance' },
  { id: 'speed', label: 'Speed Heatmap' },
  { id: 'elevation', label: 'Elevation' },
];

const CHANNEL_LABELS: ReadonlyArray<{ id: keyof TelemetryChannelVisibility; label: string }> = [
  { id: 'speed', label: 'Speed' },
  { id: 'delta', label: 'Delta' },
  { id: 'pedals', label: 'Throttle/Brake' },
  { id: 'gear', label: 'Gear' },
];

export const TelemetryCustomizerBar: React.FC<TelemetryCustomizerBarProps> = ({
  cameraMode,
  onCameraModeChange,
  trackMode,
  onTrackModeChange,
  elevationExaggeration,
  onElevationExaggerationChange,
  showCorners,
  onToggleCorners,
  speedUnit,
  onSpeedUnitChange,
  visibleChannels,
  onToggleChannel,
  driverACode,
  driverBCode,
  colorA,
  colorB,
  defaultColorA,
  defaultColorB,
  onColorAChange,
  onColorBChange,
  onResetColors,
}) => {
  const hasCustomColors = colorA !== defaultColorA || colorB !== defaultColorB;

  return (
    <section
      aria-label="Telemetry Workspace Customizer"
      className="flex flex-col gap-3 rounded-lg border border-white/10 bg-[#11151E]/95 p-4 text-white shadow-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-2">
        <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#38BDF8]">
          // VISUALIZER &amp; TRACE CUSTOMIZATION
        </span>
        <span className="font-mono text-[10px] text-[#8494AB]">
          CAMERA • OVERLAY • ELEVATION • UNITS • CHANNELS • COLORS
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-3 font-mono text-xs">
        {/* Camera Mode */}
        <div className="flex flex-col gap-1.5">
          <span className="text-[10px] uppercase tracking-wider text-[#8494AB]">CAMERA RIG</span>
          <div className="flex flex-wrap gap-1">
            {CAMERA_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onCameraModeChange(m.id)}
                aria-pressed={cameraMode === m.id}
                className={`whitespace-nowrap rounded border px-2.5 py-1 text-[11px] transition-colors ${
                  cameraMode === m.id
                    ? 'border-[#38BDF8] bg-[#38BDF8]/20 text-white font-bold'
                    : 'border-white/10 bg-white/[0.03] text-[#8494AB] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Track Ribbon Mode */}
        <div className="flex flex-col gap-1.5">
          <span className="text-[10px] uppercase tracking-wider text-[#8494AB]">TRACK OVERLAY</span>
          <div className="flex flex-wrap gap-1">
            {TRACK_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onTrackModeChange(m.id)}
                aria-pressed={trackMode === m.id}
                className={`whitespace-nowrap rounded border px-2.5 py-1 text-[11px] transition-colors ${
                  trackMode === m.id
                    ? 'border-[#E10600] bg-[#E10600]/20 text-white font-bold'
                    : 'border-white/10 bg-white/[0.03] text-[#8494AB] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Elevation Scale + Corner Pins + Units */}
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="telemetry-elev-exaggeration" className="text-[10px] uppercase tracking-wider text-[#8494AB]">
              ELEVATION: <strong className="text-white">{elevationExaggeration}x</strong>
            </label>
            <input
              id="telemetry-elev-exaggeration"
              type="range"
              min={1}
              max={5}
              step={1}
              value={elevationExaggeration}
              onChange={(e) => onElevationExaggerationChange(Number(e.target.value))}
              className="w-24 accent-[#38BDF8] cursor-pointer"
            />
          </div>

          <button
            type="button"
            onClick={onToggleCorners}
            aria-pressed={showCorners}
            className={`whitespace-nowrap rounded border px-2.5 py-1 text-[11px] transition-colors ${
              showCorners
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 font-bold'
                : 'border-white/10 bg-white/[0.03] text-[#8494AB] hover:text-white'
            }`}
          >
            Corner Pins: {showCorners ? 'ON' : 'OFF'}
          </button>

          <div className="flex items-center rounded border border-white/10 bg-black/40 p-0.5" role="group" aria-label="Speed unit">
            <button
              type="button"
              onClick={() => onSpeedUnitChange('kmh')}
              aria-pressed={speedUnit === 'kmh'}
              className={`rounded px-2 py-1 text-[11px] transition-colors ${
                speedUnit === 'kmh' ? 'bg-white/20 text-white font-bold' : 'text-[#8494AB] hover:text-white'
              }`}
            >
              km/h
            </button>
            <button
              type="button"
              onClick={() => onSpeedUnitChange('mph')}
              aria-pressed={speedUnit === 'mph'}
              className={`rounded px-2 py-1 text-[11px] transition-colors ${
                speedUnit === 'mph' ? 'bg-white/20 text-white font-bold' : 'text-[#8494AB] hover:text-white'
              }`}
            >
              mph
            </button>
          </div>
        </div>
      </div>

      {/* Bottom row: Channel Toggles + Driver Colors */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/5 font-mono text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] uppercase tracking-wider text-[#8494AB] mr-1">CHANNELS:</span>
          {CHANNEL_LABELS.map((ch) => {
            const active = visibleChannels[ch.id];
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => onToggleChannel(ch.id)}
                aria-pressed={active}
                className={`whitespace-nowrap rounded border px-2.5 py-1 text-[11px] transition-colors ${
                  active
                    ? 'border-[#00D2FF]/50 bg-[#00D2FF]/15 text-white font-bold'
                    : 'border-white/10 bg-white/[0.02] text-[#6e7681] hover:text-white'
                }`}
              >
                {active ? '✓ ' : ''}
                {ch.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
            <span>{driverACode}</span>
            <input
              type="color"
              aria-label={`${driverACode} highlight color`}
              value={colorA}
              onChange={(e) => onColorAChange(e.target.value)}
              className="h-6 w-8 cursor-pointer rounded border border-white/15 bg-transparent p-0"
            />
          </label>
          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
            <span>{driverBCode}</span>
            <input
              type="color"
              aria-label={`${driverBCode} highlight color`}
              value={colorB}
              onChange={(e) => onColorBChange(e.target.value)}
              className="h-6 w-8 cursor-pointer rounded border border-white/15 bg-transparent p-0"
            />
          </label>
          {hasCustomColors && (
            <button
              type="button"
              onClick={onResetColors}
              className="rounded border border-white/10 bg-white/5 px-2 py-1 text-[10px] text-[#8494AB] hover:text-white"
            >
              Reset Colors
            </button>
          )}
        </div>
      </div>
    </section>
  );
};

export default TelemetryCustomizerBar;
