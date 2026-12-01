import React from 'react';
import type {
  CustomStrategyComparison,
  StintConfig,
  TyreCompound,
} from '../strategyMath';

export interface CustomStrategyBuilderProps {
  totalLaps: number;
  stints: StintConfig[];
  onChange: (nextStints: StintConfig[]) => void;
  customResult?: CustomStrategyComparison;
  optimalName: string;
  optimalP50Sec: number;
}

const COMPOUND_META: Record<TyreCompound, { short: string; label: string; bg: string; text: string }> = {
  SOFT: { short: 'S', label: 'Soft', bg: '#EF4444', text: '#FFFFFF' },
  MEDIUM: { short: 'M', label: 'Medium', bg: '#FFD700', text: '#090B10' },
  HARD: { short: 'H', label: 'Hard', bg: '#E2E8F0', text: '#090B10' },
  INTER: { short: 'I', label: 'Inter', bg: '#22C55E', text: '#090B10' },
  WET: { short: 'W', label: 'Wet', bg: '#38BDF8', text: '#090B10' },
};

const ALL_COMPOUNDS: TyreCompound[] = ['SOFT', 'MEDIUM', 'HARD', 'INTER', 'WET'];

function rebalanceRemainingStints(stints: StintConfig[], totalLaps: number): StintConfig[] {
  if (stints.length === 0) return [{ compound: 'MEDIUM', laps: totalLaps }];
  const copy = stints.map((s) => ({ ...s }));
  let usedBeforeLast = 0;
  for (let i = 0; i < copy.length - 1; i++) {
    const maxAllowed = Math.max(1, totalLaps - usedBeforeLast - (copy.length - 1 - i));
    copy[i].laps = Math.max(1, Math.min(maxAllowed, Math.round(copy[i].laps)));
    usedBeforeLast += copy[i].laps;
  }
  copy[copy.length - 1].laps = Math.max(1, totalLaps - usedBeforeLast);
  return copy;
}

export const CustomStrategyBuilder: React.FC<CustomStrategyBuilderProps> = ({
  totalLaps,
  stints,
  onChange,
  customResult,
  optimalName,
  optimalP50Sec,
}) => {
  const handleCompoundChange = (idx: number, compound: TyreCompound) => {
    const next = stints.map((s, i) => (i === idx ? { ...s, compound } : s));
    onChange(next);
  };

  const handleLapsChange = (idx: number, rawLaps: number) => {
    const clamped = Math.max(1, Math.min(totalLaps - (stints.length - 1), rawLaps || 1));
    const next = stints.map((s, i) => (i === idx ? { ...s, laps: clamped } : s));
    onChange(rebalanceRemainingStints(next, totalLaps));
  };

  const handleAddStint = () => {
    if (stints.length >= 4 || totalLaps < stints.length + 1) return;
    const splitIdx = stints.length - 1;
    const lastLaps = stints[splitIdx].laps;
    const giveLaps = Math.max(2, Math.floor(lastLaps / 2));
    const next = [
      ...stints.slice(0, splitIdx),
      { compound: stints[splitIdx].compound, laps: Math.max(1, lastLaps - giveLaps) },
      { compound: 'SOFT' as TyreCompound, laps: giveLaps },
    ];
    onChange(rebalanceRemainingStints(next, totalLaps));
  };

  const handleRemoveStint = (idx: number) => {
    if (stints.length <= 1) return;
    const filtered = stints.filter((_, i) => i !== idx);
    onChange(rebalanceRemainingStints(filtered, totalLaps));
  };

  const applyQuickPreset = (compounds: TyreCompound[]) => {
    const count = compounds.length;
    const each = Math.floor(totalLaps / count);
    const built = compounds.map((compound, idx) => ({
      compound,
      laps: idx === count - 1 ? totalLaps - each * (count - 1) : each,
    }));
    onChange(built);
  };

  const deltaSec = customResult ? customResult.deltaVsOptimalSec : 0;
  const deltaPositive = deltaSec > 0.05;
  const deltaFaster = deltaSec < -0.05;

  let runningLap = 1;

  return (
    <section
      aria-label="Custom Strategy Builder"
      data-testid="custom-strategy-builder"
      className="flex flex-col gap-4 rounded-lg border border-[#00D2FF]/30 bg-[#11151E] p-4 text-white shadow-xl"
    >
      {/* Header + Live Delta Badge */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/5 pb-3">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2 font-mono text-xs font-bold text-[#00D2FF]">
            <span className="h-2 w-2 rounded-full bg-[#00D2FF]" />
            <span>CUSTOM PIT-WALL STINT BUILDER (UP TO 4 STINTS)</span>
          </div>
          <span className="font-mono text-[11px] text-[#8494AB]">
            Choose Pirelli tyre compounds and stint lengths to pit your custom call against the optimal baseline.
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          {customResult && (
            <div
              data-testid="custom-strategy-delta-badge"
              className={`rounded border px-3 py-1.5 font-bold ${
                deltaFaster
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : deltaPositive
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                  : 'border-[#00D2FF]/40 bg-[#00D2FF]/15 text-[#00D2FF]'
              }`}
            >
              Your Custom Strategy vs. {optimalName.split(':')[0]}:{' '}
              {deltaSec >= 0 ? `+${deltaSec.toFixed(2)}s` : `${deltaSec.toFixed(2)}s`} (P50 {customResult.p50Sec}s vs{' '}
              {optimalP50Sec}s)
            </div>
          )}

          {stints.length < 4 && (
            <button
              type="button"
              onClick={handleAddStint}
              className="rounded border border-[#00D2FF]/40 bg-[#00D2FF]/15 px-3 py-1.5 font-bold text-[#00D2FF] hover:bg-[#00D2FF]/25 transition-colors"
            >
              + Add Stint
            </button>
          )}
        </div>
      </div>

      {/* Visual Pirelli Stint Timeline Bar */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between font-mono text-[10px] text-[#8494AB]">
          <span>RACE DISTANCE TIMELINE ({totalLaps} LAPS)</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[#6e7681]">TEMPLATES:</span>
            <button
              type="button"
              onClick={() => applyQuickPreset(['SOFT', 'HARD'])}
              className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-slate-300 hover:text-white"
            >
              S ➔ H (1-Stop)
            </button>
            <button
              type="button"
              onClick={() => applyQuickPreset(['SOFT', 'MEDIUM', 'HARD'])}
              className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-slate-300 hover:text-white"
            >
              S ➔ M ➔ H (2-Stop)
            </button>
            <button
              type="button"
              onClick={() => applyQuickPreset(['MEDIUM', 'INTER', 'MEDIUM'])}
              className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-slate-300 hover:text-white"
            >
              M ➔ I ➔ M (Mixed)
            </button>
          </div>
        </div>

        <div className="flex h-8 w-full overflow-hidden rounded border border-white/15 bg-[#090B10]">
          {stints.map((stint, idx) => {
            const meta = COMPOUND_META[stint.compound];
            const widthPct = Math.max(4, (stint.laps / Math.max(1, totalLaps)) * 100);
            const startLap = runningLap;
            const endLap = runningLap + stint.laps - 1;
            runningLap = endLap + 1;

            return (
              <div
                key={`timeline_${idx}`}
                style={{ width: `${widthPct}%`, backgroundColor: meta.bg, color: meta.text }}
                className="flex items-center justify-center px-1.5 font-mono text-[11px] font-extrabold border-r border-[#090B10]/60 last:border-r-0 truncate"
                title={`Stint ${idx + 1}: ${meta.label} (${stint.laps} laps, L${startLap}-L${endLap})`}
              >
                {meta.short} ({startLap}–{endLap})
              </div>
            );
          })}
        </div>
      </div>

      {/* Individual Stint Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 font-mono text-xs">
        {stints.map((stint, idx) => {
          const isLast = idx === stints.length - 1;
          const meta = COMPOUND_META[stint.compound];
          return (
            <div
              key={`stint_card_${idx}`}
              className="flex flex-col gap-2 rounded border border-white/10 bg-[#181D28] p-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-white">
                  STINT {idx + 1}
                </span>
                <div className="flex items-center gap-2">
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                    style={{ backgroundColor: meta.bg, color: meta.text }}
                  >
                    {meta.short}
                  </span>
                  {stints.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveStint(idx)}
                      aria-label={`Remove stint ${idx + 1}`}
                      className="rounded border border-white/10 px-1.5 py-0.5 text-[10px] text-[#8494AB] hover:text-white hover:border-red-400/50"
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor={`stint-compound-${idx}`} className="block text-[10px] text-[#8494AB] mb-1">
                  COMPOUND
                </label>
                <select
                  id={`stint-compound-${idx}`}
                  value={stint.compound}
                  onChange={(e) => handleCompoundChange(idx, e.target.value as TyreCompound)}
                  className="w-full rounded border border-white/15 bg-[#090B10] px-2 py-1 text-xs text-white outline-none focus:border-[#00D2FF]"
                >
                  {ALL_COMPOUNDS.map((comp) => (
                    <option key={comp} value={comp}>
                      {COMPOUND_META[comp].label} ({COMPOUND_META[comp].short})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor={`stint-laps-${idx}`} className="flex items-center justify-between text-[10px] text-[#8494AB] mb-1">
                  <span>{isLast ? 'FINAL STINT LAPS' : 'STINT LENGTH (LAPS)'}</span>
                  <strong className="text-white">{stint.laps} L</strong>
                </label>
                <input
                  id={`stint-laps-${idx}`}
                  type="number"
                  min={1}
                  max={Math.max(1, totalLaps - (stints.length - 1))}
                  value={stint.laps}
                  onChange={(e) => handleLapsChange(idx, parseInt(e.target.value, 10))}
                  disabled={isLast && stints.length > 1}
                  className="w-full rounded border border-white/15 bg-[#090B10] px-2 py-1 text-xs text-white disabled:opacity-60"
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

export default CustomStrategyBuilder;
