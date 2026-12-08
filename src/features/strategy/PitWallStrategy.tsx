import React from 'react';
import { StrategyParamsPanel } from './StrategyParamsPanel';
import { PitWallAnalytics } from './components/PitWallAnalytics';
import { CustomStrategyBuilder } from './components/CustomStrategyBuilder';
import { usePitWallState } from './hooks/usePitWallState';
import { ExperimentalBadge } from '../../components/ui/ExperimentalBadge';
import { CopyShareLinkButton } from '../../components/ui/CopyShareLinkButton';
import { usePageMeta } from '../../hooks/usePageMeta';
import { F1TermTooltip } from '../../components/ui/F1TermTooltip';
import { InsightBanner } from '../../components/ui/InsightBanner';

export const PitWallStrategy: React.FC = () => {
  const {
    circuit,
    activePreset,
    currentParams,
    customStints,
    setCustomStints,
    result,
    isSimulating,
    handleCircuitChange,
    handleParamChange,
    handleResetDefaults,
    handleRerollSeed,
  } = usePitWallState();

  usePageMeta({
    title: `Pit-Wall Strategy Simulator (${activePreset.name}) — F1 // ARCHIVE`,
    description: `Deterministic Monte Carlo pit-wall strategy optimizer for ${activePreset.name}.`,
    canonicalPath: '/pitwall',
  });

  const winningStrat =
    result.strategies.find((s) => s.id === result.winningStrategyId) || result.strategies[0];

  return (
    <div className="relative min-h-[calc(100vh-80px)] w-full bg-[#090B10] py-6 text-white">
      <div className="w-full max-w-[1920px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 flex flex-col gap-6">
        {/* Header Bar */}
        <section className="flex flex-col gap-3 rounded-lg border border-white/10 bg-[#11151E] p-5 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-mono text-xs text-[#8494AB]">
              <span className="h-2 w-2 rounded-full bg-[#E10600] animate-pulse" />
              <span className="font-bold text-white uppercase tracking-wider">
                MONTE CARLO PIT-WALL STRATEGY ENGINE
              </span>
              <span className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-emerald-400">
                {isSimulating ? 'SIMULATING...' : `SOLVED IN ${result.computeTimeMs}ms`}
              </span>
            </div>

            <CopyShareLinkButton label="Share Strategy Scenario" />
          </div>

          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-wide text-white">
              Race Strategy &amp; <F1TermTooltip termKey="undercut">Undercut</F1TermTooltip> Optimizer
            </h1>
            <p className="font-mono text-xs text-[#8494AB] mt-0.5">
              {currentParams.iterations.toLocaleString()} PERMUTATIONS PER DISPATCH • SEEDED DETERMINISTIC MULBERRY32 PRNG
            </p>
          </div>
        </section>

        {/* Beginner Insight Banner */}
        <InsightBanner
          title="The Undercut & Tyre Degradation"
          insight="An undercut involves pitting 1–2 laps before the car ahead. Fresh tyres provide instant grip, allowing the driver to set a rapid out-lap and pass their rival when they pit later. Tyre degradation measures how much pace drops per lap."
          ruleTag="STRATEGY BASICS"
        />

        {/* Quarantine Disclaimer */}
        <ExperimentalBadge disclaimer="Monte Carlo race strategy model — deterministic seeded projection for pit-wall analysis, not official FIA/team telemetry." />

        {/* Editable Parameters Panel */}
        <StrategyParamsPanel
          circuit={circuit}
          params={currentParams}
          onCircuitChange={handleCircuitChange}
          onParamChange={handleParamChange}
          onResetDefaults={handleResetDefaults}
          onRerollSeed={handleRerollSeed}
        />

        {/* Dedicated Custom Strategy Builder Card */}
        <CustomStrategyBuilder
          totalLaps={currentParams.totalLaps}
          stints={customStints}
          onChange={setCustomStints}
          customResult={result.customStrategy}
          optimalName={winningStrat?.name || 'Optimal'}
          optimalP50Sec={winningStrat?.p50Sec || 0}
        />

        {/* Analytics Display */}
        <PitWallAnalytics result={result} circuitName={activePreset.name} />
      </div>
    </div>
  );
};

export default PitWallStrategy;
