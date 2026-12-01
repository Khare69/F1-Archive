import React, { useMemo, useState, useRef, useCallback, useEffect } from 'react';
import type { TelemetryShowdown, MiniSector } from '../../../types/telemetry';
import { UPlotWrapper } from '../../../components/charts/UPlotWrapper';
import {
  buildAlignedTelemetryData,
  buildSpeedChartOptions,
  buildDeltaChartOptions,
  buildPedalChartOptions,
  buildGearChartOptions,
  convertSpeedValue,
} from '../uplotTelemetryConfig';
import { serializeResultsToCsv, triggerBlobDownload } from '../../historian/utils/exportResults';
import type { QueryResultColumn } from '../../historian/types';
import type { SpeedUnit, TelemetryChannelVisibility } from './TelemetryCustomizerBar';

export interface TelemetryTraceChartProps {
  showdown: TelemetryShowdown;
  currentTime: number;
  duration: number;
  onSeek: (time: number) => void;
  onScrubProgress?: (distNorm: number | null) => void;
  speedUnit?: SpeedUnit;
  visibleChannels?: TelemetryChannelVisibility;
  showCorners?: boolean;
  colorA?: string;
  colorB?: string;
}

const DEFAULT_CHANNELS: TelemetryChannelVisibility = {
  speed: true,
  delta: true,
  pedals: true,
  gear: true,
};

export const TelemetryTraceChart: React.FC<TelemetryTraceChartProps> = ({
  showdown,
  currentTime,
  duration,
  onSeek,
  onScrubProgress,
  speedUnit = 'kmh',
  visibleChannels = DEFAULT_CHANNELS,
  showCorners = true,
  colorA,
  colorB,
}) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [hoveredSector, setHoveredSector] = useState<MiniSector | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const accentA = colorA || showdown.driverA.teamColor;
  const accentB = colorB || showdown.driverB.teamColor;
  const unitLabel = speedUnit === 'mph' ? 'MPH' : 'KM/H';

  const aligned = useMemo(() => {
    return buildAlignedTelemetryData(showdown);
  }, [showdown]);

  // Ref holds live playback fraction so uPlot options remain referentially stable (no 12.5 Hz destroy/rebuild)
  const currentFraction = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;
  const currentFractionRef = useRef<number>(currentFraction);
  currentFractionRef.current = currentFraction;
  const getProgressRef = useCallback(() => currentFractionRef.current, []);

  const speedOpts = useMemo(
    () =>
      buildSpeedChartOptions(showdown, getProgressRef, {
        speedUnit,
        showCorners,
        colorA: accentA,
        colorB: accentB,
      }),
    [showdown, getProgressRef, speedUnit, showCorners, accentA, accentB]
  );
  const deltaOpts = useMemo(
    () => buildDeltaChartOptions(showdown, getProgressRef),
    [showdown, getProgressRef]
  );
  const pedalOpts = useMemo(
    () => buildPedalChartOptions(showdown, getProgressRef),
    [showdown, getProgressRef]
  );
  const gearOpts = useMemo(
    () =>
      buildGearChartOptions(showdown, getProgressRef, {
        colorA: accentA,
        colorB: accentB,
      }),
    [showdown, getProgressRef, accentA, accentB]
  );

  // Columnar data slices for the 4 channels
  const convertedSpeedA = useMemo(
    () => (speedUnit === 'mph' ? aligned.speedA.map((s) => convertSpeedValue(s, 'mph')) : aligned.speedA),
    [aligned.speedA, speedUnit]
  );
  const convertedSpeedB = useMemo(
    () => (speedUnit === 'mph' ? aligned.speedB.map((s) => convertSpeedValue(s, 'mph')) : aligned.speedB),
    [aligned.speedB, speedUnit]
  );

  const speedData = useMemo<uPlot.AlignedData>(
    () => [aligned.distNorm, convertedSpeedA, convertedSpeedB],
    [aligned.distNorm, convertedSpeedA, convertedSpeedB]
  );
  const deltaData = useMemo<uPlot.AlignedData>(
    () => [aligned.distNorm, aligned.deltaSec],
    [aligned.distNorm, aligned.deltaSec]
  );
  const pedalData = useMemo<uPlot.AlignedData>(
    () => [
      aligned.distNorm,
      aligned.throttleA,
      aligned.brakeA,
      aligned.throttleB,
      aligned.brakeB,
    ],
    [aligned]
  );
  const gearData = useMemo<uPlot.AlignedData>(
    () => [aligned.distNorm, aligned.gearA, aligned.gearB],
    [aligned.distNorm, aligned.gearA, aligned.gearB]
  );

  // Throttled cursor index handler to sync scrubbing with 3D ghost view
  const handleCursorIndexChange = useCallback(
    (idx: number | null) => {
      setHoveredIndex(idx);
      if (onScrubProgress) {
        if (rafIdRef.current) cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = requestAnimationFrame(() => {
          if (idx != null && idx >= 0 && idx < aligned.distNorm.length) {
            onScrubProgress(aligned.distNorm[idx]);
          } else {
            onScrubProgress(null);
          }
        });
      }
    },
    [aligned.distNorm, onScrubProgress]
  );

  useEffect(() => {
    return () => {
      if (rafIdRef.current) cancelAnimationFrame(rafIdRef.current);
    };
  }, []);

  const handleExportCsv = useCallback(() => {
    const codeA = showdown.driverA.driverCode;
    const codeB = showdown.driverB.driverCode;
    const columns: QueryResultColumn[] = [
      { key: 'dist_pct', label: 'DISTANCE_PCT', type: 'number' },
      { key: 'speed_a', label: `SPEED_${codeA}_${unitLabel}`, type: 'number' },
      { key: 'speed_b', label: `SPEED_${codeB}_${unitLabel}`, type: 'number' },
      { key: 'delta_sec', label: 'DELTA_SEC', type: 'number' },
      { key: 'throttle_a', label: `THROTTLE_${codeA}_PCT`, type: 'number' },
      { key: 'brake_a', label: `BRAKE_${codeA}_PCT`, type: 'number' },
      { key: 'throttle_b', label: `THROTTLE_${codeB}_PCT`, type: 'number' },
      { key: 'brake_b', label: `BRAKE_${codeB}_PCT`, type: 'number' },
      { key: 'gear_a', label: `GEAR_${codeA}`, type: 'number' },
      { key: 'gear_b', label: `GEAR_${codeB}`, type: 'number' },
    ];
    const rows = aligned.distNorm.map((d, i) => ({
      dist_pct: Number((d * 100).toFixed(2)),
      speed_a: convertedSpeedA[i],
      speed_b: convertedSpeedB[i],
      delta_sec: aligned.deltaSec[i],
      throttle_a: aligned.throttleA[i],
      brake_a: aligned.brakeA[i],
      throttle_b: aligned.throttleB[i],
      brake_b: aligned.brakeB[i],
      gear_a: aligned.gearA[i],
      gear_b: aligned.gearB[i],
    }));
    const csv = serializeResultsToCsv(columns, rows);
    triggerBlobDownload(csv, `${showdown.slug}_telemetry.csv`, 'text/csv;charset=utf-8;');
  }, [aligned, convertedSpeedA, convertedSpeedB, showdown, unitLabel]);

  const handleExportJson = useCallback(() => {
    const payload = {
      slug: showdown.slug,
      title: showdown.title,
      circuit: showdown.circuitName,
      speedUnit,
      driverA: showdown.driverA.driverCode,
      driverB: showdown.driverB.driverCode,
      samples: aligned.distNorm.map((d, i) => ({
        distanceFraction: d,
        speedA: convertedSpeedA[i],
        speedB: convertedSpeedB[i],
        deltaSec: aligned.deltaSec[i],
        throttleA: aligned.throttleA[i],
        brakeA: aligned.brakeA[i],
        throttleB: aligned.throttleB[i],
        brakeB: aligned.brakeB[i],
        gearA: aligned.gearA[i],
        gearB: aligned.gearB[i],
      })),
    };
    triggerBlobDownload(
      JSON.stringify(payload, null, 2),
      `${showdown.slug}_telemetry.json`,
      'application/json;charset=utf-8;'
    );
  }, [aligned, convertedSpeedA, convertedSpeedB, showdown, speedUnit]);

  // Determine active sample for the top telemetry readout strip
  const activeIdx = useMemo(() => {
    if (hoveredIndex != null && hoveredIndex >= 0 && hoveredIndex < aligned.distNorm.length) {
      return hoveredIndex;
    }
    let closestIdx = 0;
    let minDiff = Infinity;
    for (let i = 0; i < aligned.distNorm.length; i++) {
      const diff = Math.abs(aligned.distNorm[i] - currentFraction);
      if (diff < minDiff) {
        minDiff = diff;
        closestIdx = i;
      }
    }
    return closestIdx;
  }, [hoveredIndex, aligned.distNorm, currentFraction]);

  const activeSample = {
    distPct: ((aligned.distNorm[activeIdx] ?? 0) * 100).toFixed(1),
    speedA: Math.round(convertedSpeedA[activeIdx] ?? 0),
    speedB: Math.round(convertedSpeedB[activeIdx] ?? 0),
    delta: aligned.deltaSec[activeIdx] ?? 0,
    throttleA: aligned.throttleA[activeIdx] ?? 0,
    brakeA: aligned.brakeA[activeIdx] ?? 0,
    gearA: aligned.gearA[activeIdx] ?? 0,
    gearB: aligned.gearB[activeIdx] ?? 0,
  };

  const displayTopSpeedA = Math.round(convertSpeedValue(showdown.driverA.topSpeed, speedUnit));
  const displayTopSpeedB = Math.round(convertSpeedValue(showdown.driverB.topSpeed, speedUnit));
  const anyChannelVisible =
    visibleChannels.speed || visibleChannels.delta || visibleChannels.pedals || visibleChannels.gear;

  return (
    <div className="flex flex-col w-full rounded border border-white/10 bg-[#11151E] p-4 text-white">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/5 pb-3">
        <div>
          <span className="font-mono text-[10px] uppercase tracking-wider text-[#E10600]">
            // 4-CHANNEL SYNCHRONIZED TELEMETRY TRACE
          </span>
          <h3 className="font-display text-base font-bold tracking-wide text-white">
            {showdown.title}
          </h3>
        </div>

        {/* Driver Comparison Badges + Lap Export */}
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <div
            className="flex items-center gap-2 rounded border px-2.5 py-1 bg-white/[0.02]"
            style={{ borderColor: accentA }}
          >
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: accentA }} />
            <span className="font-bold text-white">{showdown.driverA.driverName}</span>
            <span className="text-neutral-400">{showdown.driverA.lapTime}</span>
            <span className="text-[10px] text-neutral-500">
              {displayTopSpeedA} {unitLabel}
            </span>
          </div>

          <span className="text-[10px] uppercase text-neutral-500 font-bold">VS</span>

          <div
            className="flex items-center gap-2 rounded border px-2.5 py-1 bg-white/[0.02]"
            style={{ borderColor: accentB }}
          >
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: accentB }} />
            <span className="font-bold text-white">{showdown.driverB.driverName}</span>
            <span className="text-neutral-400">{showdown.driverB.lapTime}</span>
            <span className="text-[10px] text-neutral-500">
              {displayTopSpeedB} {unitLabel}
            </span>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="rounded border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
          >
            Export Lap CSV
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="rounded border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
          >
            Export Lap JSON
          </button>
        </div>
      </div>

      {/* Top Telemetry Live Readout Strip */}
      <div className="my-2.5 grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2 rounded border border-white/5 bg-[#181D28] px-3 py-2 font-mono text-xs tabular-nums">
        <div>
          <span className="block text-[10px] text-[#8494AB]">DISTANCE</span>
          <span className="font-bold text-white">{activeSample.distPct}%</span>
        </div>
        <div>
          <span className="block text-[10px] text-[#8494AB]">
            SPD ({showdown.driverA.driverCode})
          </span>
          <span className="font-bold" style={{ color: accentA }}>
            {activeSample.speedA} {unitLabel}
          </span>
        </div>
        <div>
          <span className="block text-[10px] text-[#8494AB]">
            SPD ({showdown.driverB.driverCode})
          </span>
          <span className="font-bold" style={{ color: accentB }}>
            {activeSample.speedB} {unitLabel}
          </span>
        </div>
        <div>
          <span className="block text-[10px] text-[#8494AB]">DELTA (A - B)</span>
          <span
            className={`font-bold ${
              activeSample.delta < 0 ? 'text-[#22C55E]' : activeSample.delta > 0 ? 'text-[#EF4444]' : 'text-neutral-400'
            }`}
          >
            {activeSample.delta >= 0 ? `+${activeSample.delta.toFixed(3)}s` : `${activeSample.delta.toFixed(3)}s`}
          </span>
        </div>
        <div>
          <span className="block text-[10px] text-[#8494AB]">THROTTLE</span>
          <span className="font-bold text-[#22C55E]">{activeSample.throttleA}%</span>
        </div>
        <div>
          <span className="block text-[10px] text-[#8494AB]">BRAKE</span>
          <span className="font-bold text-[#EF4444]">{activeSample.brakeA}%</span>
        </div>
        <div>
          <span className="block text-[10px] text-[#8494AB]">GEAR (A / B)</span>
          <span className="font-bold text-white">
            G{activeSample.gearA} / G{activeSample.gearB}
          </span>
        </div>
      </div>

      {/* 25 Mini-Sector Strip (clickable to jump to sector start) */}
      {showdown.miniSectors25 && showdown.miniSectors25.length > 0 && (
        <div className="mb-3 flex flex-col gap-1">
          <div className="flex items-center justify-between text-[10px] font-mono text-[#8494AB]">
            <span>25 MINI-SECTORS (DELTA DOMINANCE • CLICK TO SEEK)</span>
            {hoveredSector && (
              <span className="text-white">
                Sector {hoveredSector.index + 1}: Faster Driver {hoveredSector.fasterDriver} (
                {hoveredSector.deltaSeconds != null ? `${hoveredSector.deltaSeconds.toFixed(3)}s` : ''})
              </span>
            )}
          </div>
          <div className="flex h-2.5 w-full overflow-hidden rounded bg-white/5">
            {showdown.miniSectors25.map((ms) => {
              const bg =
                ms.fasterDriver === 'A'
                  ? accentA
                  : ms.fasterDriver === 'B'
                  ? accentB
                  : '#8494AB';
              return (
                <button
                  key={ms.index}
                  type="button"
                  aria-label={`Jump to mini-sector ${ms.index + 1}`}
                  className="h-full flex-1 border-0 p-0 cursor-pointer transition-opacity hover:opacity-80"
                  style={{ backgroundColor: bg }}
                  onClick={() => onSeek(ms.startDistanceFraction * duration)}
                  onMouseEnter={() => setHoveredSector(ms)}
                  onMouseLeave={() => setHoveredSector(null)}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Stacked Synchronized uPlot Channels */}
      {!anyChannelVisible ? (
        <div className="rounded border border-white/10 bg-[#090B10] p-6 text-center font-mono text-xs text-[#8494AB]">
          All telemetry trace channels are currently hidden. Re-enable a channel in the Customizer above.
        </div>
      ) : (
        <div className="flex flex-col gap-2 w-full">
          {visibleChannels.speed && (
            <UPlotWrapper
              options={speedOpts}
              data={speedData}
              heightPx={150}
              redrawTrigger={currentFraction}
              ariaLabel={`${showdown.title} Speed Telemetry Trace`}
              onCursorIndexChange={handleCursorIndexChange}
            />
          )}

          {visibleChannels.delta && (
            <UPlotWrapper
              options={deltaOpts}
              data={deltaData}
              heightPx={85}
              redrawTrigger={currentFraction}
              ariaLabel="Lap Time Delta Telemetry"
              onCursorIndexChange={handleCursorIndexChange}
            />
          )}

          {visibleChannels.pedals && (
            <UPlotWrapper
              options={pedalOpts}
              data={pedalData}
              heightPx={95}
              redrawTrigger={currentFraction}
              ariaLabel="Throttle and Brake Input Telemetry"
              onCursorIndexChange={handleCursorIndexChange}
            />
          )}

          {visibleChannels.gear && (
            <UPlotWrapper
              options={gearOpts}
              data={gearData}
              heightPx={80}
              redrawTrigger={currentFraction}
              ariaLabel="Gear Shift Telemetry"
              onCursorIndexChange={handleCursorIndexChange}
            />
          )}
        </div>
      )}
    </div>
  );
};

export default TelemetryTraceChart;
