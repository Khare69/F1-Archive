import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryStates, parseAsString, parseAsStringLiteral } from 'nuqs';
import { getDriverById, getTeamById } from '../../data/dataService';
import { useDrivers, useTeams } from '../../hooks/useArchiveData';
import { useTeammatesMap } from '../../services/archiveDataClient';
import { usePageMeta } from '../../hooks/usePageMeta';
import { exportPosterAsPng } from '../../utils/posterExport';
import type { Driver } from '../../types/f1';
import type { RawTeammateH2HRecord } from './comparison/comparisonMetrics';
import { DriverSelectorBar } from './comparison/DriverSelectorBar';
import { ComparisonStatTable } from './comparison/ComparisonStatTable';
import { TeammateH2HPanel } from './comparison/TeammateH2HPanel';
import { CopyShareLinkButton } from '../../components/ui/CopyShareLinkButton';
import { F1TermTooltip } from '../../components/ui/F1TermTooltip';
import { InsightBanner } from '../../components/ui/InsightBanner';
import { InspectQueryButton } from '../../components/DevTools/InspectQueryButton';

export const DriverComparison: React.FC = () => {
  const { data: drivers, isLoading: driversLoading } = useDrivers();
  useTeams();
  const [searchParams] = useSearchParams();

  // nuqs query state for d1, d2, and mode (leave d1/d2 nullable so legacy ?a=/ ?b= params work cleanly)
  const [params, setParams] = useQueryStates({
    d1: parseAsString,
    d2: parseAsString,
    mode: parseAsStringLiteral(['raw', 'normalized'] as const).withDefault('raw'),
  });

  const { d1, d2, mode } = params;

  const driverAId = d1 || searchParams.get('a');
  const driverBId = d2 || searchParams.get('b');

  const { driverA, driverB } = useMemo(() => {
    if (drivers.length === 0) {
      return { driverA: undefined, driverB: undefined };
    }
    const resolveDriver = (queryVal: string | null, fallbackId: string): Driver => {
      if (!queryVal) return getDriverById(fallbackId) || drivers[0];
      const clean = queryVal.trim().toLowerCase();
      const match = drivers.find(
        (d) =>
          d.id.toLowerCase() === clean ||
          (d.slug && d.slug.toLowerCase() === clean) ||
          (d.code && d.code.toLowerCase() === clean)
      );
      return match || getDriverById(fallbackId) || drivers[0];
    };
    return {
      driverA: resolveDriver(driverAId, 'VER'),
      driverB: resolveDriver(driverBId, 'HAM'),
    };
  }, [drivers, driverAId, driverBId]);

  const teamA = driverA ? getTeamById(driverA.teamId) : undefined;
  const teamB = driverB ? getTeamById(driverB.teamId) : undefined;

  const colorA = teamA?.color || '#00D2FF';
  const colorB = teamB?.color || '#FF1E1E';

  // Zero-dependency SEO & JSON-LD Injection
  usePageMeta({
    title:
      driverA && driverB
        ? `${driverA.name} vs ${driverB.name} — Head-to-Head Benchmark`
        : 'Driver Head-to-Head Comparison',
    description:
      driverA && driverB
        ? `Compare career telemetry, World Championships, Grand Prix victories, era-normalized points share, and mutual teammate battles between ${driverA.name} and ${driverB.name}.`
        : 'Compare Formula 1 driver careers, championships, wins, and mutual teammate head-to-head records.',
    canonicalPath:
      driverA && driverB
        ? `/drivers/compare?d1=${driverA.id}&d2=${driverB.id}`
        : '/drivers/compare',
    jsonLd:
      driverA && driverB
        ? {
            '@context': 'https://schema.org',
            '@type': 'SportsEvent',
            name: `${driverA.name} vs ${driverB.name} Career Comparison`,
            description: `Statistical head-to-head analysis between ${driverA.name} and ${driverB.name}`,
            competitor: [
              {
                '@type': 'Person',
                name: driverA.name,
                nationality: driverA.country,
                roleName: 'Formula 1 Driver',
                birthDate: driverA.birthDate || driverA.dateOfBirth,
              },
              {
                '@type': 'Person',
                name: driverB.name,
                nationality: driverB.country,
                roleName: 'Formula 1 Driver',
                birthDate: driverB.birthDate || driverB.dateOfBirth,
              },
            ],
          }
        : undefined,
  });

  // Query lazy-loaded teammate records
  const { data: teammatesMap } = useTeammatesMap();

  const [isExportingPoster, setIsExportingPoster] = useState(false);

  if (!driverA || !driverB) {
    return (
      <div className="driver-comparison-page w-full max-w-[1920px] mx-auto py-8">
        <div className="border border-white/10 rounded-lg p-8 bg-[#11151E]/90 text-center font-mono text-xs text-slate-400">
          {driversLoading ? '// LOADING DRIVER COMPARISON TELEMETRY...' : '// NO DRIVER RECORDS AVAILABLE'}
        </div>
      </div>
    );
  }

  const handleSelectA = (newId: string) => setParams({ d1: newId, a: null } as Record<string, string | null>);
  const handleSelectB = (newId: string) => setParams({ d2: newId, b: null } as Record<string, string | null>);
  const handleSelectPair = (newA: string, newB: string) => setParams({ d1: newA, d2: newB });
  const handleSwap = () => {
    const nextA = driverB.code || driverB.id;
    const nextB = driverA.code || driverA.id;
    setParams({ d1: nextA, d2: nextB });
  };
  const handleModeToggle = (newMode: 'raw' | 'normalized') => setParams({ mode: newMode });

  const handleExportPoster = async () => {
    setIsExportingPoster(true);
    try {
      await exportPosterAsPng({
        title: `${driverA.name.toUpperCase()} VS ${driverB.name.toUpperCase()}`,
        subtitle: `HEAD-TO-HEAD CAREER & ERA-NORMALIZED COMPARISON (${driverA.country} vs ${driverB.country})`,
        rows: [
          { label: 'WORLD CHAMPIONSHIPS', value: `${driverA.championships} vs ${driverB.championships}`, color: '#FFD700' },
          { label: 'GRAND PRIX WINS', value: `${driverA.wins} vs ${driverB.wins}`, color: '#00D2FF' },
          { label: 'PODIUM FINISHES', value: `${driverA.podiums} vs ${driverB.podiums}`, color: '#00E701' },
          { label: 'CAREER STARTS', value: `${driverA.starts || 0} vs ${driverB.starts || 0}` },
          { label: 'POINTS SHARE %', value: `${driverA.pointsSharePct || 0}% vs ${driverB.pointsSharePct || 0}%`, color: '#FF8000' }
        ],
        filename: `comparison-${driverA.code || driverA.id}-vs-${driverB.code || driverB.id}.png`
      });
    } finally {
      setIsExportingPoster(false);
    }
  };

  return (
    <div className="driver-comparison-page w-full max-w-[1920px] mx-auto py-2 space-y-6">
      {/* Header Banner */}
      <div className="border border-white/10 rounded-lg p-6 bg-[#11151E]/90 backdrop-blur-md">
        <div className="flex items-center justify-between gap-4 mb-2 flex-wrap">
          <span className="font-telemetry text-xs text-cyan-400 tracking-wider">// TELEMETRY COMPARATOR</span>
          <div className="flex items-center gap-2">
            <InspectQueryButton
              query={{
                title: `${driverA.name} vs ${driverB.name} Career Query (SQLite)`,
                sql: `SELECT d.name, d.abbreviation, COUNT(CASE WHEN rr.position_number = 1 THEN 1 END) AS wins, COUNT(*) AS total_races FROM driver d JOIN race_result rr ON d.id = rr.driver_id WHERE d.id IN ('${driverA.id.replace(/'/g, "''")}', '${driverB.id.replace(/'/g, "''")}') GROUP BY d.id;`,
              }}
              label="H2H SQL"
            />
            <span className="font-telemetry text-xs text-slate-400 border border-white/10 px-2 py-0.5 rounded">
              HEAD-TO-HEAD BENCHMARK
            </span>
            <CopyShareLinkButton />
          </div>
        </div>
        <h1 className="text-2xl sm:text-3xl font-black text-slate-100 tracking-tight font-headline">
          DRIVER <span className="text-cyan-400">HEAD-TO-HEAD</span> COMPARISON
        </h1>
        <p className="text-sm text-slate-400 mt-1 max-w-3xl">
          Compare career world championships, Grand Prix victories, era-normalized points share,{' '}
          <F1TermTooltip termKey="pole-to-win">pole to win</F1TermTooltip> conversions, and mutual teammate battles between any two pilots in Formula 1 history.
        </p>
      </div>

      {/* Beginner Insight Banner */}
      <InsightBanner
        title="Era Normalization in Formula 1"
        insight="Scoring systems have changed radically from 8 points for a win in 1950 to 25 points today. Era normalization calculates points share relative to available points in that season, allowing direct cross-generational comparison."
        ruleTag="ERA ANALYSIS"
      />

      {/* Selector & Controls Bar */}
      <DriverSelectorBar
        drivers={drivers}
        driverAId={driverA.id}
        driverBId={driverB.id}
        colorA={colorA}
        colorB={colorB}
        mode={mode}
        onSelectA={handleSelectA}
        onSelectB={handleSelectB}
        onSelectPair={handleSelectPair}
        onSwap={handleSwap}
        onToggleMode={handleModeToggle}
        onExportPoster={handleExportPoster}
        isExportingPoster={isExportingPoster}
      />

      {/* Teammate Head-to-Head Panel (When pilots shared a team) */}
      <TeammateH2HPanel
        teammatesMap={teammatesMap as Record<string, RawTeammateH2HRecord> | undefined}
        leftSlug={driverA.slug || driverA.id}
        rightSlug={driverB.slug || driverB.id}
        colorA={colorA}
        colorB={colorB}
      />

      {/* Showdown Profile Cards and Metric Telemetry Rows */}
      <ComparisonStatTable
        driverA={driverA}
        driverB={driverB}
        teamA={teamA}
        teamB={teamB}
        colorA={colorA}
        colorB={colorB}
        mode={mode}
      />
    </div>
  );
};
