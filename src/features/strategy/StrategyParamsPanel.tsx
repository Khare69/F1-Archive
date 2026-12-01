import React, { useState, useMemo } from 'react';
import {
  computeUndercutDelta,
  type StrategyEngineParams,
  type WeatherProfile,
} from './strategyMath';
import { ExperimentalBadge } from '../../components/ui/ExperimentalBadge';

export interface CircuitPreset {
  id: string;
  name: string;
  laps: number;
  baseLapTimeSec: number;
  pitLossSec: number;
  scProbPct: number;
  defaultTempC: number;
  isExperimental?: boolean;
}

export const CIRCUIT_PRESETS: CircuitPreset[] = [
  { id: 'bahrain', name: 'Bahrain (Sakhir International)', laps: 57, baseLapTimeSec: 91.2, pitLossSec: 22.8, scProbPct: 30, defaultTempC: 31 },
  { id: 'monaco', name: 'Monaco (Monte Carlo)', laps: 78, baseLapTimeSec: 74.2, pitLossSec: 19.5, scProbPct: 65, defaultTempC: 36 },
  { id: 'silverstone', name: 'Silverstone (British GP)', laps: 52, baseLapTimeSec: 88.5, pitLossSec: 21.5, scProbPct: 35, defaultTempC: 34 },
  { id: 'spa', name: 'Spa-Francorchamps (Belgian GP)', laps: 44, baseLapTimeSec: 104.5, pitLossSec: 23.0, scProbPct: 45, defaultTempC: 24 },
  { id: 'monza', name: 'Monza (Autodromo Nazionale)', laps: 53, baseLapTimeSec: 81.8, pitLossSec: 24.5, scProbPct: 25, defaultTempC: 40 },
  { id: 'singapore', name: 'Singapore (Marina Bay)', laps: 62, baseLapTimeSec: 94.6, pitLossSec: 25.5, scProbPct: 75, defaultTempC: 33 },
  { id: 'suzuka', name: 'Suzuka (Japanese GP)', laps: 53, baseLapTimeSec: 91.8, pitLossSec: 22.0, scProbPct: 35, defaultTempC: 30 },
  { id: 'interlagos', name: 'Interlagos (São Paulo GP)', laps: 71, baseLapTimeSec: 72.4, pitLossSec: 20.5, scProbPct: 55, defaultTempC: 38 },
  { id: 'madrid2026', name: 'Madrid 2026 (Circuito Madring — Exp)', laps: 56, baseLapTimeSec: 89.4, pitLossSec: 22.5, scProbPct: 40, defaultTempC: 39, isExperimental: true },
];

export interface StrategyParamsPanelProps {
  circuit: string;
  params: StrategyEngineParams;
  onCircuitChange: (circuitId: string) => void;
  onParamChange: <K extends keyof StrategyEngineParams>(key: K, value: StrategyEngineParams[K]) => void;
  onResetDefaults: () => void;
  onRerollSeed: () => void;
}

const WEATHER_OPTIONS: ReadonlyArray<{ id: WeatherProfile; label: string }> = [
  { id: 'dry', label: 'Dry' },
  { id: 'mixed', label: 'Mixed Rain' },
  { id: 'wet', label: 'Full Wet' },
];

export const StrategyParamsPanel: React.FC<StrategyParamsPanelProps> = ({
  circuit,
  params,
  onCircuitChange,
  onParamChange,
  onResetDefaults,
  onRerollSeed,
}) => {
  const [showEquations, setShowEquations] = useState(false);

  const selectedPreset = useMemo(
    () => CIRCUIT_PRESETS.find((c) => c.id === circuit),
    [circuit]
  );

  const undercut = useMemo(() => computeUndercutDelta(params), [params]);

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-white/10 bg-[#11151E] p-4 text-white shadow-lg">
      {/* Top Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/5 pb-3">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="circuit-select" className="font-mono text-xs uppercase tracking-wider text-[#8494AB]">
            CIRCUIT:
          </label>
          <select
            id="circuit-select"
            value={circuit}
            onChange={(e) => onCircuitChange(e.target.value)}
            className="rounded border border-white/15 bg-[#181D28] px-3 py-1.5 font-mono text-xs text-white outline-none focus:border-[#E10600]"
          >
            {CIRCUIT_PRESETS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.laps} L)
              </option>
            ))}
          </select>
          {selectedPreset?.isExperimental && <ExperimentalBadge compact />}
        </div>

        <div className="flex items-center gap-2 font-mono text-xs">
          <button
            type="button"
            onClick={onResetDefaults}
            className="rounded border border-white/10 bg-white/5 px-2.5 py-1 text-[#8494AB] hover:text-white transition-colors"
          >
            ↺ RESET DEFAULTS
          </button>
          <button
            type="button"
            onClick={onRerollSeed}
            className="rounded border border-white/10 bg-white/5 px-2.5 py-1 text-[#8494AB] hover:text-white transition-colors"
          >
            🎲 RE-ROLL SEED ({params.seed})
          </button>
        </div>
      </div>

      {/* Editable Core Numeric Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 font-mono text-xs">
        <div>
          <label htmlFor="total-laps-input" className="block text-[10px] text-[#8494AB] uppercase">TOTAL LAPS</label>
          <input
            id="total-laps-input"
            type="number"
            min={10}
            max={85}
            value={params.totalLaps}
            onChange={(e) => onParamChange('totalLaps', parseInt(e.target.value, 10) || 50)}
            className="w-full rounded border border-white/10 bg-[#181D28] px-2 py-1 text-white"
          />
        </div>

        <div>
          <label htmlFor="base-pace-input" className="block text-[10px] text-[#8494AB] uppercase">BASE PACE (S)</label>
          <input
            id="base-pace-input"
            type="number"
            step="0.1"
            min={55}
            max={130}
            value={params.baseLapTimeSec}
            onChange={(e) => onParamChange('baseLapTimeSec', parseFloat(e.target.value) || 88.5)}
            className="w-full rounded border border-white/10 bg-[#181D28] px-2 py-1 text-white"
          />
        </div>

        <div>
          <label htmlFor="pit-loss-input" className="block text-[10px] text-[#8494AB] uppercase">PIT LOSS (S)</label>
          <input
            id="pit-loss-input"
            type="number"
            step="0.5"
            min={14}
            max={35}
            value={params.pitLossSec}
            onChange={(e) => onParamChange('pitLossSec', parseFloat(e.target.value) || 21.5)}
            className="w-full rounded border border-white/10 bg-[#181D28] px-2 py-1 text-white"
          />
        </div>

        <div>
          <label htmlFor="fuel-penalty-input" className="block text-[10px] text-[#8494AB] uppercase">FUEL PENALTY (S/L)</label>
          <input
            id="fuel-penalty-input"
            type="number"
            step="0.005"
            min={0}
            max={0.15}
            value={params.fuelPenaltyPerLapSec}
            onChange={(e) => onParamChange('fuelPenaltyPerLapSec', parseFloat(e.target.value) || 0.035)}
            className="w-full rounded border border-white/10 bg-[#181D28] px-2 py-1 text-white"
          />
        </div>

        <div>
          <label htmlFor="soft-deg-input" className="block text-[10px] text-[#8494AB] uppercase">SOFT DEG (S/L)</label>
          <input
            id="soft-deg-input"
            type="number"
            step="0.005"
            min={0.01}
            max={0.5}
            value={params.softDegPerLapSec}
            onChange={(e) => onParamChange('softDegPerLapSec', parseFloat(e.target.value) || 0.095)}
            className="w-full rounded border border-white/10 bg-[#181D28] px-2 py-1 text-white"
          />
        </div>

        <div>
          <label htmlFor="med-deg-input" className="block text-[10px] text-[#8494AB] uppercase">MED DEG (S/L)</label>
          <input
            id="med-deg-input"
            type="number"
            step="0.005"
            min={0.01}
            max={0.5}
            value={params.mediumDegPerLapSec}
            onChange={(e) => onParamChange('mediumDegPerLapSec', parseFloat(e.target.value) || 0.055)}
            className="w-full rounded border border-white/10 bg-[#181D28] px-2 py-1 text-white"
          />
        </div>

        <div>
          <label htmlFor="hard-deg-input" className="block text-[10px] text-[#8494AB] uppercase">HARD DEG (S/L)</label>
          <input
            id="hard-deg-input"
            type="number"
            step="0.005"
            min={0.01}
            max={0.5}
            value={params.hardDegPerLapSec}
            onChange={(e) => onParamChange('hardDegPerLapSec', parseFloat(e.target.value) || 0.032)}
            className="w-full rounded border border-white/10 bg-[#181D28] px-2 py-1 text-white"
          />
        </div>

        <div>
          <label htmlFor="sc-prob-input" className="block text-[10px] text-[#8494AB] uppercase">SC PROBABILITY (%)</label>
          <input
            id="sc-prob-input"
            type="number"
            min={0}
            max={100}
            value={params.safetyCarProbPct}
            onChange={(e) => onParamChange('safetyCarProbPct', parseInt(e.target.value, 10) || 35)}
            className="w-full rounded border border-white/10 bg-[#181D28] px-2 py-1 text-white"
          />
        </div>
      </div>

      {/* Environment, Weather & Traffic Strip + Undercut Window Callout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 border-t border-white/5 pt-3 font-mono text-xs items-center">
        {/* Track Temperature */}
        <div className="lg:col-span-3 flex flex-col gap-1">
          <label htmlFor="track-temp-slider" className="flex items-center justify-between text-[10px] uppercase text-[#8494AB]">
            <span>TRACK TEMP</span>
            <strong className="text-amber-300">{params.trackTempC}°C</strong>
          </label>
          <input
            id="track-temp-slider"
            type="range"
            min={18}
            max={55}
            step={1}
            value={params.trackTempC}
            onChange={(e) => onParamChange('trackTempC', parseInt(e.target.value, 10) || 34)}
            className="w-full accent-amber-400 cursor-pointer"
          />
        </div>

        {/* Weather Mode */}
        <div className="lg:col-span-4 flex flex-col gap-1">
          <span className="text-[10px] uppercase text-[#8494AB]">WEATHER PROFILE</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {WEATHER_OPTIONS.map((w) => (
              <button
                key={w.id}
                type="button"
                aria-pressed={params.weather === w.id}
                onClick={() => onParamChange('weather', w.id)}
                className={`rounded border px-2.5 py-1 text-[11px] transition-colors ${
                  params.weather === w.id
                    ? 'border-[#38BDF8] bg-[#38BDF8]/20 text-white font-bold'
                    : 'border-white/10 bg-white/[0.03] text-[#8494AB] hover:text-white'
                }`}
              >
                {w.label}
              </button>
            ))}

            {params.weather === 'mixed' && (
              <div className="flex items-center gap-1 text-[10px] text-slate-300 ml-1">
                <span>Rain L</span>
                <input
                  type="number"
                  aria-label="Rain start lap"
                  min={1}
                  max={params.totalLaps}
                  value={params.rainStartLap}
                  onChange={(e) => onParamChange('rainStartLap', parseInt(e.target.value, 10) || 1)}
                  className="w-12 rounded border border-white/15 bg-[#181D28] px-1.5 py-0.5 text-center text-white"
                />
                <span>–</span>
                <input
                  type="number"
                  aria-label="Rain end lap"
                  min={params.rainStartLap}
                  max={params.totalLaps}
                  value={params.rainEndLap}
                  onChange={(e) => onParamChange('rainEndLap', parseInt(e.target.value, 10) || params.totalLaps)}
                  className="w-12 rounded border border-white/15 bg-[#181D28] px-1.5 py-0.5 text-center text-white"
                />
              </div>
            )}
          </div>
        </div>

        {/* Traffic Penalty Toggle */}
        <div className="lg:col-span-2 flex flex-col gap-1">
          <span className="text-[10px] uppercase text-[#8494AB]">REJOINING TRAFFIC</span>
          <button
            type="button"
            aria-pressed={params.trafficPenalty}
            onClick={() => onParamChange('trafficPenalty', !params.trafficPenalty)}
            className={`rounded border px-2.5 py-1 text-[11px] text-left transition-colors ${
              params.trafficPenalty
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-300 font-bold'
                : 'border-white/10 bg-white/[0.03] text-[#8494AB] hover:text-white'
            }`}
          >
            {params.trafficPenalty ? 'Traffic Penalty: ON (+1.6s)' : 'Clean Air Rejoin: OFF'}
          </button>
        </div>

        {/* Undercut / Overcut Delta Estimate */}
        <div className="lg:col-span-3 rounded border border-cyan-500/20 bg-cyan-500/5 px-3 py-2 text-[11px]">
          <div className="text-[10px] uppercase tracking-wider text-cyan-300 font-bold">
            UNDERCUT POWER ESTIMATE
          </div>
          <div className="text-slate-200 mt-0.5">
            ~<strong className="text-white">{undercut.netTwoLapGainSec >= 0 ? `+${undercut.netTwoLapGainSec}` : undercut.netTwoLapGainSec}s</strong> net 2-lap delta • Window{' '}
            <strong className="text-cyan-300">
              L{undercut.recommendedWindow[0]}–L{undercut.recommendedWindow[1]}
            </strong>
          </div>
        </div>
      </div>

      {/* Collapsible Equations Disclosure */}
      <div className="border-t border-white/5 pt-2">
        <button
          type="button"
          onClick={() => setShowEquations(!showEquations)}
          className="flex items-center gap-1.5 font-mono text-[11px] text-[#8494AB] hover:text-white transition-colors"
        >
          <span>{showEquations ? '▼ HIDE' : '▶ SHOW'} OPEN ENGINEERING MODEL EQUATIONS</span>
        </button>

        {showEquations && (
          <div className="mt-2 rounded border border-white/5 bg-[#181D28] p-3 font-mono text-xs text-neutral-300 space-y-1.5">
            <div className="text-[#38BDF8] font-bold">Thermal &amp; Weather Stint Pace Formulation:</div>
            <div className="bg-black/40 p-2 rounded text-[11px] text-emerald-400">
              t_lap = t_base + offset_compound + deg * (1 + 0.014 * (tempC - 34)) * (stintLap - 1)^1.15 + weatherPenalty - fuelPen * (raceLap - 1)
            </div>
            <div className="text-[11px] text-[#8494AB] space-y-1">
              <div>• <b>Compound Offsets:</b> Soft -0.80s, Medium 0.00s, Hard +0.65s, Inter +2.40s, Full Wet +5.20s.</div>
              <div>• <b>Thermal Multiplier:</b> Calibrated at 34°C neutral baseline; elevated track temperatures accelerate rubber degradation linearly.</div>
              <div>• <b>Wet Surface Interaction:</b> Slick compounds incur +9.5s grip penalty on wet laps; Inter/Wet overheat (+3.8s, 1.8x deg) on a dry line.</div>
              <div>• <b>Traffic Penalty:</b> Optional +1.60s dirty-air out-lap penalty applied when rejoining into midfield traffic after a green-flag stop.</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default StrategyParamsPanel;
