import React, { useEffect, useCallback, useMemo } from 'react';
import type { PlaybackHandle } from './GhostLapViewer3D';
import { useOptionalReducedMotion } from '../../../contexts/UserPreferencesContext';
import { getCuratedCorners } from '../../../data/circuitCorners';

interface TransportControlsProps {
  playbackRef: React.MutableRefObject<PlaybackHandle>;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  loop?: boolean;
  circuitId?: string;
  sectorBoundaries?: [number, number, number];
  onPlayPauseToggle: () => void;
  onSeek: (time: number) => void;
  onSpeedChange: (speed: number) => void;
  onLoopToggle?: () => void;
  onReset: () => void;
}

export const TransportControls: React.FC<TransportControlsProps> = ({
  playbackRef,
  currentTime,
  duration,
  isPlaying,
  loop = false,
  circuitId = '',
  sectorBoundaries = [0.33, 0.66, 1.0],
  onPlayPauseToggle,
  onSeek,
  onSpeedChange,
  onLoopToggle,
  onReset,
}) => {
  const hasReducedMotion = useOptionalReducedMotion();

  const corners = useMemo(() => (circuitId ? getCuratedCorners(circuitId) : []), [circuitId]);
  const microStepSec = Math.max(0.05, duration * 0.005);

  // Keyboard accessibility listeners (ArrowLeft, ArrowRight step ±0.5% lap distance)
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement ||
        document.activeElement instanceof HTMLSelectElement
      ) {
        return;
      }

      if (e.code === 'ArrowLeft') {
        e.preventDefault();
        onSeek(Math.max(0, playbackRef.current.time - microStepSec));
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        onSeek(Math.min(duration, playbackRef.current.time + microStepSec));
      }
    },
    [onSeek, playbackRef, duration, microStepSec]
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  const formatTime = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const remainingSecs = (secs % 60).toFixed(3);
    return `${String(mins).padStart(2, '0')}:${remainingSecs.padStart(6, '0')}`;
  };

  const currentSpeed = playbackRef.current.speed;
  const speeds = [0.25, 0.5, 1.0, 1.5, 2.0, 4.0];

  const sectorJumps = [
    { label: 'Start', t: 0 },
    { label: 'S1', t: sectorBoundaries[0] * duration },
    { label: 'S2', t: sectorBoundaries[1] * duration },
    { label: 'S3', t: Math.max(0, sectorBoundaries[2] * duration - 0.1) },
  ];

  return (
    <div
      className="flex flex-col gap-3 rounded-lg border border-white/10 bg-[#11151E] p-3.5 shadow-lg w-full text-white"
      role="region"
      aria-label="Telemetry Playback Controls"
    >
      <div className="flex flex-wrap items-center gap-3 w-full">
        {/* Primary Transport Buttons */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            className="inline-flex h-9 w-9 items-center justify-center rounded border border-white/10 bg-white/5 text-white hover:bg-white/15 hover:border-white/20 transition-colors"
            onClick={onReset}
            title="Reset to Lap Start (Home key / R)"
            aria-label="Reset to Lap Start"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <polygon points="19 20 9 12 19 4 19 20"></polygon>
              <line x1="5" y1="19" x2="5" y2="5"></line>
            </svg>
          </button>

          <button
            type="button"
            className="inline-flex h-9 w-9 items-center justify-center rounded border border-white/10 bg-white/5 text-white hover:bg-white/15 hover:border-white/20 transition-colors"
            onClick={() => onSeek(Math.max(0, currentTime - microStepSec))}
            title="Micro-step Backward -0.5% lap (Left Arrow)"
            aria-label="Step Backward 0.5%"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <polyline points="15 18 9 12 15 6"></polyline>
            </svg>
          </button>

          <button
            type="button"
            className={`inline-flex h-10 w-10 items-center justify-center rounded border transition-colors ${
              isPlaying
                ? 'border-[#EF4444] bg-[#EF4444] text-white shadow-[0_0_12px_rgba(239,68,68,0.5)]'
                : 'border-[#E10600] bg-[#E10600] text-white shadow-[0_0_12px_rgba(225,6,0,0.5)]'
            }`}
            onClick={onPlayPauseToggle}
            title={isPlaying ? 'Pause Playback (Space)' : 'Play Ghost Lap (Space)'}
            aria-label={isPlaying ? 'Pause Ghost Lap' : 'Play Ghost Lap'}
          >
            {isPlaying ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <rect x="6" y="4" width="4" height="16"></rect>
                <rect x="14" y="4" width="4" height="16"></rect>
              </svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <polygon points="5 3 19 12 5 21 5 3"></polygon>
              </svg>
            )}
          </button>

          <button
            type="button"
            className="inline-flex h-9 w-9 items-center justify-center rounded border border-white/10 bg-white/5 text-white hover:bg-white/15 hover:border-white/20 transition-colors"
            onClick={() => onSeek(Math.min(duration, currentTime + microStepSec))}
            title="Micro-step Forward +0.5% lap (Right Arrow)"
            aria-label="Step Forward 0.5%"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <polyline points="9 18 15 12 9 6"></polyline>
            </svg>
          </button>

          {/* Speed Multiplier Pills (0.25x .. 4x) */}
          <div className="flex items-center rounded border border-white/10 bg-black/40 p-0.5 ml-1">
            {speeds.map((s) => (
              <button
                key={s}
                type="button"
                className={`rounded px-2 py-1 font-mono text-[11px] transition-colors ${
                  currentSpeed === s
                    ? 'bg-white/20 text-white font-bold'
                    : 'text-[#8494AB] hover:text-white'
                }`}
                onClick={() => onSpeedChange(s)}
                title={`Set playback speed to ${s}x`}
                aria-label={`Playback speed ${s}x`}
              >
                {s}x
              </button>
            ))}
          </div>

          {onLoopToggle && (
            <button
              type="button"
              onClick={onLoopToggle}
              aria-pressed={loop}
              className={`rounded border px-2.5 py-1.5 font-mono text-[11px] transition-colors ${
                loop
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 font-bold'
                  : 'border-white/10 bg-white/5 text-[#8494AB] hover:text-white'
              }`}
              title="Toggle continuous lap loop"
            >
              ↻ LOOP
            </button>
          )}
        </div>

        {/* Scrubbing Timeline Slider */}
        <div className="flex flex-1 items-center min-w-[180px]">
          <label htmlFor="telemetry-scrubber" className="sr-only">
            Lap Telemetry Timeline Scrubber
          </label>
          <input
            id="telemetry-scrubber"
            type="range"
            min="0"
            max={duration}
            step="0.05"
            value={currentTime}
            onChange={(e) => onSeek(parseFloat(e.target.value))}
            className="w-full h-1.5 rounded-lg bg-white/10 appearance-none cursor-pointer accent-[#E10600]"
            aria-valuemin={0}
            aria-valuemax={duration}
            aria-valuenow={currentTime}
            aria-valuetext={`${formatTime(currentTime)} of ${formatTime(duration)}`}
          />
        </div>

        {/* Timestamp Digital Readout */}
        <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums shrink-0 text-white">
          <span className="font-bold text-white">{formatTime(currentTime)}</span>
          <span className="text-neutral-500">/</span>
          <span className="text-[#8494AB]">{formatTime(duration)}</span>
          {hasReducedMotion && (
            <span
              className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300 ml-1"
              title="Reduced motion active: instant camera transitions enabled"
            >
              [REDUCED MOTION]
            </span>
          )}
        </div>
      </div>

      {/* Quick Sector & Corner Jump Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-2 font-mono text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] uppercase tracking-wider text-[#8494AB] mr-1">JUMP TO:</span>
          {sectorJumps.map((jmp) => (
            <button
              key={jmp.label}
              type="button"
              onClick={() => onSeek(Math.min(duration, Math.max(0, jmp.t)))}
              className="rounded border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[#CBD5E1] hover:border-[#38BDF8]/50 hover:text-white transition-colors"
            >
              {jmp.label}
            </button>
          ))}

          {corners.length > 0 && (
            <select
              aria-label="Jump to track corner"
              defaultValue=""
              onChange={(e) => {
                const cornerNum = Number(e.target.value);
                const found = corners.find((c) => c.number === cornerNum);
                if (found) onSeek(found.t * duration);
                e.target.value = '';
              }}
              className="ml-1 rounded border border-white/15 bg-[#181D28] px-2 py-0.5 text-[11px] text-slate-200 outline-none focus:border-[#38BDF8]"
            >
              <option value="">Corner Jump ({corners.length})…</option>
              {corners.map((c) => (
                <option key={c.number} value={c.number}>
                  T{c.number} — {c.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <span className="text-[10px] text-[#6e7681]">
          SPACE Play/Pause • R Reset • ←/→ ±0.5% Lap Step
        </span>
      </div>
    </div>
  );
};

export default TransportControls;
