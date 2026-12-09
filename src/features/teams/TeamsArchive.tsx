import React, { useMemo, useState, useEffect } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { useQueryState, parseAsStringLiteral } from 'nuqs';
import type { ColumnDef } from '@tanstack/react-table';
import {
  getActive2026Teams,
  getHistoricTeams,
  getTeamById,
  getTeamDrivers,
} from '../../data/dataService';
import {
  useTeams,
  useDrivers,
  useF1DBMetadata,
} from '../../hooks/useArchiveData';
import type { Team } from '../../types/f1';
import { FallbackImage } from '../../components/FallbackImage/FallbackImage';
import { StatCard } from '../../components/StatCard/StatCard';
import { usePageMeta } from '../../hooks/usePageMeta';
import { TelemetryDataTable } from '../../components/ui/TelemetryDataTable';
import { CopyShareLinkButton } from '../../components/ui/CopyShareLinkButton';
import { ConstructorCrestMark } from '../../components/ui/ConstructorCrestMark';
import { ensureReadableTextColor } from '../../utils/colorContrast';

export const TeamsArchive: React.FC = () => {
  const { teamId } = useParams<{ teamId?: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { data: allTeams, isLoading: teamsLoading } = useTeams();
  useDrivers();
  const { data: meta } = useF1DBMetadata();
  const [showAllHistoric, setShowAllHistoric] = useState(false);

  const [grid, setGrid] = useQueryState(
    'grid',
    parseAsStringLiteral(['2026', 'historic', 'all', 'active'] as const).withDefault('2026')
  );

  const visibleTeams = useMemo(() => {
    if (grid === '2026' || grid === 'active') return getActive2026Teams();
    if (grid === 'historic') return getHistoricTeams();
    return allTeams;
  }, [grid, allTeams]);

  // Validate teamId or default to the first visible team
  const selectedTeam = getTeamById(teamId) || visibleTeams[0] || allTeams[0];
  const is2026ActiveSpec = Boolean(selectedTeam?.isActive2026 && selectedTeam.specs2026);
  const displayedChassis = selectedTeam
    ? is2026ActiveSpec
      ? selectedTeam.carName2026 || selectedTeam.specs2026?.carName || '2026 Regulation Spec'
      : selectedTeam.carName
    : '';
  const displayedPowerUnit = selectedTeam
    ? is2026ActiveSpec
      ? selectedTeam.specs2026!.powerUnit
      : selectedTeam.specs.powerUnit
    : '';
  const displayedWeight = selectedTeam
    ? is2026ActiveSpec
      ? selectedTeam.specs2026!.weight
      : selectedTeam.specs.weight
    : '';
  const displayedAero = selectedTeam
    ? is2026ActiveSpec && selectedTeam.specs2026?.activeAero
      ? 'Active Aero (X / Z-Mode)'
      : `${selectedTeam.specs.downforce} Downforce`
    : '';

  usePageMeta({
    title: selectedTeam ? `${selectedTeam.name} — Formula 1 Constructor Profile` : 'Constructors Archive — Formula 1',
    description: selectedTeam
      ? `${selectedTeam.name} Formula 1 constructor profile. ${selectedTeam.championships} World Constructors' Championships, ${selectedTeam.base} headquarters, power unit specs, and driver line-up.`
      : 'Explore Formula 1 constructors from the 1950 inaugural season to the 2026 11-team grid, technical specifications, and championships.',
    canonicalPath: `/teams${selectedTeam ? `/${selectedTeam.id}` : ''}`,
    jsonLd: selectedTeam ? {
      '@context': 'https://schema.org',
      '@type': 'SportsTeam',
      name: selectedTeam.name,
      sport: 'Formula One',
      location: selectedTeam.base,
      description: selectedTeam.description
    } : undefined
  });

  const teamDrivers = useMemo(
    () => (selectedTeam ? getTeamDrivers(selectedTeam.id) : []),
    [selectedTeam]
  );
  const { activeDrivers, historicalDrivers } = useMemo(() => {
    const byRank = (a: (typeof teamDrivers)[number], b: (typeof teamDrivers)[number]) =>
      b.championships - a.championships || b.wins - a.wins || a.name.localeCompare(b.name);
    return {
      activeDrivers: teamDrivers.filter((d) => d.isActive2026).sort(byRank),
      historicalDrivers: teamDrivers.filter((d) => !d.isActive2026).sort(byRank),
    };
  }, [teamDrivers]);

  useEffect(() => {
    setShowAllHistoric(false);
  }, [selectedTeam?.id]);

  const displayedHistoricalDrivers = showAllHistoric
    ? historicalDrivers
    : historicalDrivers.slice(0, 8);

  const readableTeamColor = ensureReadableTextColor(selectedTeam?.color || '#00D2FF');

  const handleSelectTeam = (id: string) => {
    navigate(`/teams/${id}${location.search}`);
  };

  const teamColumns: ColumnDef<Team>[] = useMemo(
    () => [
      {
        accessorKey: 'name',
        header: 'CONSTRUCTOR',
        cell: (info) => {
          const t = info.row.original;
          return (
            <div className="flex items-center gap-2 min-w-0 max-w-[140px]">
              <ConstructorCrestMark teamIdOrName={t.id} className="w-5 h-5 shrink-0" />
              <span className="font-bold text-slate-100 text-xs tracking-tight truncate">
                {t.name}
              </span>
            </div>
          );
        },
      },
      {
        accessorKey: 'championships',
        header: 'WCC',
        size: 48,
        cell: (info) => {
          const count = Number(info.getValue());
          return count > 0 ? (
            <span className="font-telemetry font-bold text-xs text-amber-400">
              {count}
            </span>
          ) : (
            <span className="text-slate-600 font-telemetry">—</span>
          );
        },
      },
      {
        accessorKey: 'isActive2026',
        header: 'ERA',
        size: 92,
        cell: (info) => {
          const t = info.row.original;
          return t.isActive2026 ? (
            <span className="inline-block whitespace-nowrap px-1.5 py-0.5 rounded text-[10px] font-telemetry font-bold bg-cyan-500/20 text-cyan-400 border border-cyan-500/30">
              2026
            </span>
          ) : (
            <span className="inline-block whitespace-nowrap pr-2 text-slate-500 text-[10px] font-telemetry">
              HISTORIC
            </span>
          );
        },
      },
    ],
    []
  );

  if (!selectedTeam) {
    return (
      <div className="teams-archive-page w-full min-w-0">
        <div className="bg-[#11151E]/90 border border-white/10 rounded-lg p-8 text-center font-mono text-xs text-slate-400">
          {teamsLoading ? '// LOADING CONSTRUCTORS REGISTRY...' : '// NO CONSTRUCTORS AVAILABLE'}
        </div>
      </div>
    );
  }

  return (
    <div className="teams-archive-page w-full min-w-0">
      <div className="grid grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)] xl:grid-cols-[380px_minmax(0,1fr)] gap-6 items-start w-full">
        {/* Left Sidebar / Timing Tower */}
        <aside className="w-full min-w-0 bg-[#11151E]/90 backdrop-blur-md border border-white/10 rounded-lg p-4 space-y-4" aria-label="Constructors list">
          <div className="flex items-center justify-between gap-2 text-xs font-telemetry border-b border-white/10 pb-3">
            <span className="text-cyan-400 font-bold whitespace-nowrap">// CONSTRUCTORS</span>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-slate-400 whitespace-nowrap">{visibleTeams.length} TEAMS</span>
              <CopyShareLinkButton />
            </div>
          </div>

          {/* Filter Tabs: Active 2026 / Historic / All */}
          <div className="flex flex-wrap gap-1.5 bg-[#0B0E14]/80 p-1.5 rounded border border-white/10">
            <button
              type="button"
              className={`flex-1 min-w-fit px-2 py-1.5 text-[11px] font-telemetry font-bold whitespace-nowrap rounded transition-colors ${
                grid === '2026' || grid === 'active'
                  ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 active'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
              onClick={() => setGrid('2026')}
            >
              ACTIVE 2026
            </button>
            <button
              type="button"
              className={`flex-1 min-w-fit px-2 py-1.5 text-[11px] font-telemetry font-bold whitespace-nowrap rounded transition-colors ${
                grid === 'historic'
                  ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 active'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
              onClick={() => setGrid('historic')}
            >
              HISTORIC
            </button>
            <button
              type="button"
              className={`flex-1 min-w-fit px-2 py-1.5 text-[11px] font-telemetry font-bold whitespace-nowrap rounded transition-colors ${
                grid === 'all'
                  ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 active'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
              onClick={() => setGrid('all')}
            >
              ALL
            </button>
          </div>

          {/* Timing Tower Table */}
          <TelemetryDataTable
            data={visibleTeams}
            columns={teamColumns}
            getRowId={(t) => t.id}
            selectedRowId={selectedTeam.id}
            getRowTeamColor={(t) => t.color}
            onRowClick={(t) => handleSelectTeam(t.id)}
            maxHeightPx={560}
            rowHeightPx={38}
            emptyMessage="No constructors found"
            ariaLabel="Constructors Timing Tower"
          />
        </aside>

        {/* Main Content Area */}
        <section aria-label="Constructor profile and specifications" className="w-full min-w-0 space-y-6">
          {/* Team Hero Header */}
          <div
            className="bg-[#11151E]/90 backdrop-blur-md border border-white/10 rounded-lg p-6 relative overflow-hidden"
            style={{ borderLeft: `4px solid ${selectedTeam.color}` }}
          >
            <div className="flex flex-col sm:flex-row justify-between items-start gap-6">
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-16 h-16 shrink-0 rounded bg-[#0B0E14]/80 border border-white/10 p-2 flex items-center justify-center">
                  <FallbackImage
                    src={selectedTeam.logoUrl}
                    alt={`${selectedTeam.name} Logo`}
                    type="team"
                    teamId={selectedTeam.id}
                    accentColor={selectedTeam.color}
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 font-telemetry text-xs text-slate-400 flex-wrap mb-1">
                    <span>CONSTRUCTOR ID: #{selectedTeam.id.toUpperCase()}</span>
                    <span>•</span>
                    <span>ENTRY YEAR: {selectedTeam.firstEntry}</span>
                    <span>•</span>
                    <span className="text-cyan-400">F1DB SYNCED (v{meta.f1dbVersion})</span>
                  </div>
                  <h1 className="text-3xl font-black text-slate-100 tracking-tight font-headline" style={{ color: readableTeamColor }}>
                    {selectedTeam.name}
                  </h1>
                  <div className="flex items-center gap-2 flex-wrap mt-1">
                    <span className="font-telemetry text-xs text-slate-400">
                      CHASSIS: <strong className="text-slate-200">{displayedChassis}</strong>
                    </span>
                    {is2026ActiveSpec && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-telemetry font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                        2026 GRID ENTRY
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="shrink-0">
                <Link
                  to={`/lab/${selectedTeam.id}`}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded text-xs font-telemetry font-bold tracking-wider uppercase border transition-colors hover:brightness-125 whitespace-nowrap"
                  style={{
                    borderColor: selectedTeam.color,
                    backgroundColor: `${selectedTeam.color}22`,
                    color: readableTeamColor,
                  }}
                >
                  <span>INSPECT 3D CHASSIS →</span>
                </Link>
              </div>
            </div>

            <p className="text-sm text-slate-300 mt-5 leading-relaxed">{selectedTeam.description}</p>
          </div>

          {/* Team Metric Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <StatCard
              label="WORLD CHAMPIONSHIPS"
              value={selectedTeam.championships}
              subtext="Constructors Titles"
              accentColor="#FFD700"
              isPrimary={selectedTeam.championships > 0}
            />
            <StatCard
              label="POLE POSITIONS"
              value={selectedTeam.polePositions}
              subtext="Pole Positions"
              accentColor={selectedTeam.color}
            />
            <StatCard
              label="FASTEST LAPS"
              value={selectedTeam.fastestLaps}
              subtext="Fastest Laps"
              accentColor="#00D2FF"
            />
            <StatCard
              label="OPERATIONAL BASE"
              value={selectedTeam.base.split(',')[0]}
              subtext={selectedTeam.base}
              accentColor="#C0C0C0"
            />
          </div>

          {/* Active 2026 Pilots */}
          {activeDrivers.length > 0 && (
            <section className="bg-[#11151E]/90 backdrop-blur-md border border-white/10 rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: selectedTeam.color }} />
                  <h2 className="text-sm font-bold tracking-wider text-slate-200 uppercase font-telemetry">
                    // 2026 ACTIVE PILOTS
                  </h2>
                </div>
                <span className="font-telemetry text-[11px] text-cyan-400">{activeDrivers.length} ACTIVE</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {activeDrivers.map((driver) => (
                  <Link
                    key={driver.id}
                    to={`/drivers/${driver.id}`}
                    className="flex items-center justify-between p-3.5 rounded bg-[#0B0E14]/80 border border-white/10 hover:border-white/25 transition-colors"
                    style={{ borderLeft: `3px solid ${selectedTeam.color}` }}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-telemetry font-bold text-sm" style={{ color: readableTeamColor }}>
                          {driver.number ? `#${driver.number}` : driver.code || '—'}
                        </span>
                        <span className="font-bold text-slate-100 text-sm">{driver.name}</span>
                      </div>
                      <div className="font-telemetry text-xs text-slate-400 mt-1">
                        <span>{driver.country}</span> • <span>{driver.wins} WINS</span>
                        {driver.championships > 0 && <span className="text-amber-400 ml-1">• {driver.championships}x WDC</span>}
                      </div>
                    </div>
                    <span className="text-slate-500 font-telemetry">→</span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Historical Drivers Roster */}
          {historicalDrivers.length > 0 && (
            <section className="bg-[#11151E]/90 backdrop-blur-md border border-white/10 rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-500" />
                  <h2 className="text-sm font-bold tracking-wider text-slate-200 uppercase font-telemetry">
                    // HISTORICAL DRIVERS ROSTER
                  </h2>
                </div>
                <span className="font-telemetry text-[11px] text-slate-400">{historicalDrivers.length} PILOTS</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {displayedHistoricalDrivers.map((driver) => (
                  <Link
                    key={driver.id}
                    to={`/drivers/${driver.id}`}
                    className="flex items-center justify-between p-3.5 rounded bg-[#0B0E14]/80 border border-white/10 hover:border-white/25 transition-colors"
                    style={{ borderLeft: `3px solid ${selectedTeam.color}` }}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-telemetry font-bold text-sm" style={{ color: readableTeamColor }}>
                          {driver.number ? `#${driver.number}` : driver.code || '—'}
                        </span>
                        <span className="font-bold text-slate-100 text-sm">{driver.name}</span>
                      </div>
                      <div className="font-telemetry text-xs text-slate-400 mt-1">
                        <span>{driver.country}</span> • <span>{driver.wins} WINS</span>
                        {driver.championships > 0 && <span className="text-amber-400 ml-1">• {driver.championships}x WDC</span>}
                      </div>
                    </div>
                    <span className="text-slate-500 font-telemetry">→</span>
                  </Link>
                ))}
              </div>

              {historicalDrivers.length > 8 && (
                <div className="pt-1 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setShowAllHistoric((prev) => !prev)}
                    className="px-3.5 py-1.5 rounded bg-[#0B0E14]/80 border border-white/10 hover:border-white/25 text-xs font-telemetry font-bold text-slate-300 hover:text-white transition-colors"
                  >
                    {showAllHistoric ? 'Show fewer' : `Show all (${historicalDrivers.length})`}
                  </button>
                </div>
              )}
            </section>
          )}

          {/* Technical Specifications */}
          <section className="bg-[#11151E]/90 backdrop-blur-md border border-white/10 rounded-lg p-5 space-y-4">
            <div className="flex items-center gap-2 border-b border-white/10 pb-3">
              <span className="w-2.5 h-2.5 rounded-full bg-cyan-400" />
              <h2 className="text-sm font-bold tracking-wider text-slate-200 uppercase font-telemetry">
                TECHNICAL SPECIFICATIONS & ARCHITECTURE
              </h2>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="bg-[#0B0E14]/80 p-3 rounded border border-white/10">
                <span className="font-telemetry text-[10px] text-slate-500 block uppercase">POWER UNIT</span>
                <strong className="text-slate-200 text-sm font-headline block mt-1">{displayedPowerUnit}</strong>
              </div>
              <div className="bg-[#0B0E14]/80 p-3 rounded border border-white/10">
                <span className="font-telemetry text-[10px] text-slate-500 block uppercase">CHASSIS</span>
                <strong className="text-slate-200 text-sm font-headline block mt-1">{displayedChassis}</strong>
              </div>
              <div className="bg-[#0B0E14]/80 p-3 rounded border border-white/10">
                <span className="font-telemetry text-[10px] text-slate-500 block uppercase">MINIMUM WEIGHT</span>
                <strong className="text-slate-200 text-sm font-headline block mt-1">{displayedWeight}</strong>
              </div>
              <div className="bg-[#0B0E14]/80 p-3 rounded border border-white/10">
                <span className="font-telemetry text-[10px] text-slate-500 block uppercase">AERODYNAMICS</span>
                <strong className="text-slate-200 text-sm font-headline block mt-1">{displayedAero}</strong>
              </div>
              <div className="bg-[#0B0E14]/80 p-3 rounded border border-white/10">
                <span className="font-telemetry text-[10px] text-slate-500 block uppercase">TOP SPEED</span>
                <strong className="text-slate-200 text-sm font-headline block mt-1">{selectedTeam.specs.topSpeed}</strong>
              </div>
              <div className="bg-[#0B0E14]/80 p-3 rounded border border-white/10">
                <span className="font-telemetry text-[10px] text-slate-500 block uppercase">TEAM PRINCIPAL</span>
                <strong className="text-slate-200 text-sm font-headline block mt-1">{selectedTeam.principal}</strong>
              </div>
            </div>
          </section>
        </section>
      </div>
    </div>
  );
};
