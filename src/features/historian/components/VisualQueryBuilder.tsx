import React, { useMemo, useState } from 'react';
import type { EntityIndex } from '../types';
import type { CompiledVisualQuery } from '../historianEngine';
import { DEFAULT_ENTITY_INDEX } from '../nlParser';

export type VisualQuestionType =
  | 'most_wins'
  | 'most_poles'
  | 'most_podiums'
  | 'world_champions'
  | 'circuit_winners'
  | 'season_standings'
  | 'constructor_dominance'
  | 'closest_battles';

export interface VisualQueryState {
  questionType: VisualQuestionType;
  driverId: string;
  constructorId: string;
  circuitId: string;
  eraOrYear: string; // 'all' | '2020s'..'1950s' | '2026'..'1950'
  topN: 5 | 10 | 25 | 50;
}

export const QUESTION_TEMPLATES: ReadonlyArray<{
  id: VisualQuestionType;
  label: string;
  description: string;
}> = [
  { id: 'most_wins', label: 'Most Grand Prix Wins', description: 'All-time or filtered race victory leaders' },
  { id: 'most_poles', label: 'Most Pole Positions & Conversion', description: 'Qualifying P1 leaders and win conversion %' },
  { id: 'most_podiums', label: 'Most Podiums', description: 'Top-3 Grand Prix finishes across F1 history' },
  { id: 'world_champions', label: 'World Championships', description: 'Drivers Championship crowns by era or driver' },
  { id: 'circuit_winners', label: 'Race Winners at a Circuit', description: 'Chronological Grand Prix winners by venue' },
  { id: 'season_standings', label: 'Season Championship Standings', description: 'Final official points table for any season' },
  { id: 'constructor_dominance', label: 'Constructor Dominance by Era', description: 'Team wins, podiums, and active seasons' },
  { id: 'closest_battles', label: 'Closest Title Battles', description: 'Smallest championship points margins in history' },
];

const DECADE_OPTIONS = ['2020s', '2010s', '2000s', '1990s', '1980s', '1970s', '1960s', '1950s'] as const;
const YEAR_OPTIONS = Array.from({ length: 2026 - 1950 + 1 }, (_, i) => String(2026 - i));

function appendEraFilter(
  eraOrYear: string,
  yearColumn: string,
  clauses: string[],
  params: (string | number)[]
): string {
  if (!eraOrYear || eraOrYear === 'all') return 'All Time';
  if (eraOrYear.endsWith('s')) {
    const start = parseInt(eraOrYear.slice(0, 4), 10);
    if (!Number.isNaN(start)) {
      clauses.push(`${yearColumn} BETWEEN ? AND ?`);
      params.push(start, start + 9);
      return `${eraOrYear}`;
    }
  }
  const yr = parseInt(eraOrYear, 10);
  if (!Number.isNaN(yr)) {
    clauses.push(`${yearColumn} = ?`);
    params.push(yr);
    return `${yr}`;
  }
  return 'All Time';
}

function resolveSeasonYear(eraOrYear: string): number {
  if (!eraOrYear || eraOrYear === 'all') return 2025;
  if (eraOrYear.endsWith('s')) {
    const start = parseInt(eraOrYear.slice(0, 4), 10);
    if (!Number.isNaN(start)) return start === 2020 ? 2025 : start + 9;
  }
  const yr = parseInt(eraOrYear, 10);
  return Number.isNaN(yr) ? 2025 : yr;
}

/**
 * Compiles Guided Visual Query Builder selections into a strict read-only parameterized SQLite query.
 */
export function compileVisualQuery(
  state: VisualQueryState,
  entities: EntityIndex = DEFAULT_ENTITY_INDEX
): CompiledVisualQuery {
  const driverName = state.driverId
    ? entities.drivers.find((d) => d.id === state.driverId)?.name || state.driverId
    : null;
  const constructorName = state.constructorId
    ? entities.constructors.find((c) => c.id === state.constructorId)?.name || state.constructorId
    : null;
  const circuitName = state.circuitId
    ? entities.circuits.find((c) => c.id === state.circuitId)?.name || state.circuitId
    : null;

  const limit = state.topN;

  switch (state.questionType) {
    case 'most_wins': {
      const clauses = ['rr.position_number = 1'];
      const params: (string | number)[] = [];
      if (state.driverId) {
        clauses.push('rr.driver_id = ?');
        params.push(state.driverId);
      }
      if (state.constructorId) {
        clauses.push('rr.constructor_id = ?');
        params.push(state.constructorId);
      }
      if (state.circuitId) {
        clauses.push('r.circuit_id = ?');
        params.push(state.circuitId);
      }
      const eraLabel = appendEraFilter(state.eraOrYear, 'r.year', clauses, params);
      params.push(limit);

      const scope = [driverName, constructorName, circuitName, eraLabel !== 'All Time' ? eraLabel : null]
        .filter(Boolean)
        .join(' • ');

      return {
        title: scope ? `Most Grand Prix Wins (${scope})` : `Top ${limit} All-Time Grand Prix Winners`,
        explanation: `Ranks drivers by Grand Prix race victories${scope ? ` filtered to ${scope}` : ' across 1950–2026'}.`,
        sql: `SELECT d.name AS driver, COUNT(*) AS wins,
       MIN(r.year) AS first_win, MAX(r.year) AS latest_win
FROM race_result rr
JOIN race r ON rr.race_id = r.id
JOIN driver d ON rr.driver_id = d.id
WHERE ${clauses.join(' AND ')}
GROUP BY d.id, d.name
ORDER BY wins DESC, d.name ASC
LIMIT ?;`,
        params,
        chartType: 'bar',
      };
    }

    case 'most_poles': {
      const clauses = ['rr.grid_position_number = 1'];
      const params: (string | number)[] = [];
      if (state.driverId) {
        clauses.push('rr.driver_id = ?');
        params.push(state.driverId);
      }
      if (state.constructorId) {
        clauses.push('rr.constructor_id = ?');
        params.push(state.constructorId);
      }
      if (state.circuitId) {
        clauses.push('r.circuit_id = ?');
        params.push(state.circuitId);
      }
      const eraLabel = appendEraFilter(state.eraOrYear, 'r.year', clauses, params);
      params.push(limit);

      const scope = [driverName, constructorName, circuitName, eraLabel !== 'All Time' ? eraLabel : null]
        .filter(Boolean)
        .join(' • ');

      return {
        title: scope ? `Pole Positions & Conversion (${scope})` : `Top ${limit} Pole Position Leaders`,
        explanation: `Counts qualifying P1 starts and authentic pole-to-win conversion percentage${scope ? ` for ${scope}` : ''}.`,
        sql: `SELECT d.name AS driver,
       COUNT(*) AS poles,
       SUM(CASE WHEN rr.position_number = 1 THEN 1 ELSE 0 END) AS pole_wins,
       ROUND(100.0 * SUM(CASE WHEN rr.position_number = 1 THEN 1 ELSE 0 END) / COUNT(*), 1) AS conversion_pct
FROM race_result rr
JOIN race r ON rr.race_id = r.id
JOIN driver d ON rr.driver_id = d.id
WHERE ${clauses.join(' AND ')}
GROUP BY d.id, d.name
ORDER BY poles DESC, pole_wins DESC, d.name ASC
LIMIT ?;`,
        params,
        chartType: 'bar',
      };
    }

    case 'most_podiums': {
      const clauses = ['rr.position_number IN (1, 2, 3)'];
      const params: (string | number)[] = [];
      if (state.driverId) {
        clauses.push('rr.driver_id = ?');
        params.push(state.driverId);
      }
      if (state.constructorId) {
        clauses.push('rr.constructor_id = ?');
        params.push(state.constructorId);
      }
      if (state.circuitId) {
        clauses.push('r.circuit_id = ?');
        params.push(state.circuitId);
      }
      const eraLabel = appendEraFilter(state.eraOrYear, 'r.year', clauses, params);
      params.push(limit);

      const scope = [driverName, constructorName, circuitName, eraLabel !== 'All Time' ? eraLabel : null]
        .filter(Boolean)
        .join(' • ');

      return {
        title: scope ? `Most Podiums (${scope})` : `Top ${limit} All-Time Podium Finishers`,
        explanation: `Counts top-3 Grand Prix finishes${scope ? ` filtered to ${scope}` : ' across all World Championship seasons'}.`,
        sql: `SELECT d.name AS driver,
       COUNT(*) AS podiums,
       SUM(CASE WHEN rr.position_number = 1 THEN 1 ELSE 0 END) AS wins
FROM race_result rr
JOIN race r ON rr.race_id = r.id
JOIN driver d ON rr.driver_id = d.id
WHERE ${clauses.join(' AND ')}
GROUP BY d.id, d.name
ORDER BY podiums DESC, wins DESC, d.name ASC
LIMIT ?;`,
        params,
        chartType: 'bar',
      };
    }

    case 'world_champions': {
      const clauses = ['sds.position_number = 1'];
      const params: (string | number)[] = [];
      if (state.driverId) {
        clauses.push('sds.driver_id = ?');
        params.push(state.driverId);
      }
      const eraLabel = appendEraFilter(state.eraOrYear, 'sds.year', clauses, params);
      params.push(limit);

      const isSingleYear = /^\d{4}$/.test(state.eraOrYear);
      if (isSingleYear) {
        return {
          title: `${eraLabel} World Drivers' Champion`,
          explanation: `Official World Drivers' Champion and championship points for ${eraLabel}.`,
          sql: `SELECT sds.year, d.name AS champion, sds.points
FROM season_driver_standing sds
JOIN driver d ON sds.driver_id = d.id
WHERE ${clauses.join(' AND ')}
ORDER BY sds.year DESC
LIMIT ?;`,
          params,
          chartType: 'table',
        };
      }

      const scope = [driverName, eraLabel !== 'All Time' ? eraLabel : null].filter(Boolean).join(' • ');
      return {
        title: scope ? `World Championships (${scope})` : 'Formula 1 World Drivers Champions',
        explanation: `Ranks World Drivers' Championship title counts${scope ? ` for ${scope}` : ' since 1950'}.`,
        sql: `SELECT d.name AS driver, COUNT(*) AS titles,
       MIN(sds.year) AS first_title, MAX(sds.year) AS latest_title
FROM season_driver_standing sds
JOIN driver d ON sds.driver_id = d.id
WHERE ${clauses.join(' AND ')}
GROUP BY d.id, d.name
ORDER BY titles DESC, first_title ASC
LIMIT ?;`,
        params,
        chartType: 'bar',
      };
    }

    case 'circuit_winners': {
      const clauses = ['rr.position_number = 1'];
      const params: (string | number)[] = [];
      if (state.circuitId) {
        clauses.push('r.circuit_id = ?');
        params.push(state.circuitId);
      }
      if (state.driverId) {
        clauses.push('rr.driver_id = ?');
        params.push(state.driverId);
      }
      if (state.constructorId) {
        clauses.push('rr.constructor_id = ?');
        params.push(state.constructorId);
      }
      const eraLabel = appendEraFilter(state.eraOrYear, 'r.year', clauses, params);
      params.push(limit);

      const target = circuitName || 'All Circuits';
      return {
        title: `Race Winners at ${target}${eraLabel !== 'All Time' ? ` (${eraLabel})` : ''}`,
        explanation: `Chronological Grand Prix winners at ${target}${driverName ? ` for ${driverName}` : ''}.`,
        sql: `SELECT r.year, r.official_name AS grand_prix, c.name AS circuit,
       d.name AS winner, co.name AS constructor, rr.grid_position_number AS grid
FROM race_result rr
JOIN race r ON rr.race_id = r.id
JOIN circuit c ON r.circuit_id = c.id
JOIN driver d ON rr.driver_id = d.id
JOIN constructor co ON rr.constructor_id = co.id
WHERE ${clauses.join(' AND ')}
ORDER BY r.year DESC, r.round DESC
LIMIT ?;`,
        params,
        chartType: 'table',
      };
    }

    case 'season_standings': {
      const targetYear = resolveSeasonYear(state.eraOrYear);
      const clauses = ['sds.year = ?'];
      const params: (string | number)[] = [targetYear];
      if (state.driverId) {
        clauses.push('sds.driver_id = ?');
        params.push(state.driverId);
      }
      params.push(limit);

      return {
        title: `${targetYear} World Drivers Championship Standings`,
        explanation: `Official top-${limit} championship classification for the ${targetYear} Formula 1 season.`,
        sql: `SELECT sds.position_number AS pos, d.name AS driver,
       sds.points, sds.championship_won
FROM season_driver_standing sds
JOIN driver d ON sds.driver_id = d.id
WHERE ${clauses.join(' AND ')}
ORDER BY sds.position_number ASC
LIMIT ?;`,
        params,
        chartType: 'bar',
      };
    }

    case 'constructor_dominance': {
      const clauses = ['1=1'];
      const params: (string | number)[] = [];
      if (state.constructorId) {
        clauses.push('rr.constructor_id = ?');
        params.push(state.constructorId);
      }
      if (state.circuitId) {
        clauses.push('r.circuit_id = ?');
        params.push(state.circuitId);
      }
      const eraLabel = appendEraFilter(state.eraOrYear, 'r.year', clauses, params);
      params.push(limit);

      const scope = [constructorName, circuitName, eraLabel !== 'All Time' ? eraLabel : null]
        .filter(Boolean)
        .join(' • ');

      return {
        title: scope ? `Constructor Dominance (${scope})` : `Constructor Dominance — All-Time Top ${limit}`,
        explanation: `Compares constructor Grand Prix wins, podiums, and active seasons${scope ? ` for ${scope}` : ''}.`,
        sql: `SELECT co.name AS constructor,
       SUM(CASE WHEN rr.position_number = 1 THEN 1 ELSE 0 END) AS wins,
       SUM(CASE WHEN rr.position_number IN (1, 2, 3) THEN 1 ELSE 0 END) AS podiums,
       COUNT(DISTINCT r.year) AS seasons_active
FROM race_result rr
JOIN race r ON rr.race_id = r.id
JOIN constructor co ON rr.constructor_id = co.id
WHERE ${clauses.join(' AND ')}
GROUP BY co.id, co.name
ORDER BY wins DESC, podiums DESC, co.name ASC
LIMIT ?;`,
        params,
        chartType: 'bar',
      };
    }

    case 'closest_battles': {
      const clauses = ['p1.position_number = 1'];
      const params: (string | number)[] = [];
      if (state.driverId) {
        clauses.push('(p1.driver_id = ? OR p2.driver_id = ?)');
        params.push(state.driverId, state.driverId);
      }
      const eraLabel = appendEraFilter(state.eraOrYear, 'p1.year', clauses, params);
      params.push(limit);

      return {
        title: `Closest Title Battles${eraLabel !== 'All Time' ? ` (${eraLabel})` : ''}`,
        explanation: 'Ranks World Drivers Championship title deciders by smallest points margin between P1 and P2.',
        sql: `SELECT p1.year,
       d1.name AS champion,
       p1.points AS champ_points,
       d2.name AS runner_up,
       p2.points AS runner_up_points,
       ROUND(p1.points - p2.points, 2) AS margin_points
FROM season_driver_standing p1
JOIN season_driver_standing p2 ON p1.year = p2.year AND p2.position_number = 2
JOIN driver d1 ON p1.driver_id = d1.id
JOIN driver d2 ON p2.driver_id = d2.id
WHERE ${clauses.join(' AND ')}
ORDER BY margin_points ASC, p1.year DESC
LIMIT ?;`,
        params,
        chartType: 'table',
      };
    }
  }
}

export interface VisualQueryBuilderProps {
  entities: EntityIndex;
  onExecute: (compiled: CompiledVisualQuery) => void;
  isLoading?: boolean;
}

export const VisualQueryBuilder: React.FC<VisualQueryBuilderProps> = ({
  entities,
  onExecute,
  isLoading = false,
}) => {
  const [state, setState] = useState<VisualQueryState>({
    questionType: 'most_wins',
    driverId: '',
    constructorId: '',
    circuitId: '',
    eraOrYear: 'all',
    topN: 10,
  });

  const compiledPreview = useMemo(() => compileVisualQuery(state, entities), [state, entities]);

  const updateAndRun = (patch: Partial<VisualQueryState>) => {
    const next = { ...state, ...patch };
    setState(next);
    onExecute(compileVisualQuery(next, entities));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onExecute(compiledPreview);
  };

  return (
    <form
      onSubmit={handleSubmit}
      aria-label="Guided Question Builder"
      className="flex flex-col gap-3 rounded-lg border border-white/10 bg-[#090B10]/85 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
          <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-200">
            GUIDED QUESTION BUILDER (NO SQL NEEDED)
          </span>
        </div>
        <span className="font-mono text-[11px] text-[#8494AB] truncate max-w-md">
          {compiledPreview.title}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 font-mono text-xs">
        <div className="lg:col-span-2">
          <label htmlFor="vqb-question-type" className="block text-[10px] uppercase text-[#8494AB] mb-1">
            QUESTION TYPE
          </label>
          <select
            id="vqb-question-type"
            value={state.questionType}
            onChange={(e) => updateAndRun({ questionType: e.target.value as VisualQuestionType })}
            className="w-full rounded border border-white/15 bg-[#181D28] px-2.5 py-2 text-xs text-white outline-none focus:border-[#00D2FF]"
          >
            {QUESTION_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="vqb-driver" className="block text-[10px] uppercase text-[#8494AB] mb-1">
            DRIVER
          </label>
          <select
            id="vqb-driver"
            value={state.driverId}
            onChange={(e) => updateAndRun({ driverId: e.target.value })}
            className="w-full rounded border border-white/15 bg-[#181D28] px-2.5 py-2 text-xs text-white outline-none focus:border-[#00D2FF]"
          >
            <option value="">All Drivers</option>
            {entities.drivers.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="vqb-constructor" className="block text-[10px] uppercase text-[#8494AB] mb-1">
            CONSTRUCTOR
          </label>
          <select
            id="vqb-constructor"
            value={state.constructorId}
            onChange={(e) => updateAndRun({ constructorId: e.target.value })}
            className="w-full rounded border border-white/15 bg-[#181D28] px-2.5 py-2 text-xs text-white outline-none focus:border-[#00D2FF]"
          >
            <option value="">All Teams</option>
            {entities.constructors.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="vqb-circuit" className="block text-[10px] uppercase text-[#8494AB] mb-1">
            CIRCUIT
          </label>
          <select
            id="vqb-circuit"
            value={state.circuitId}
            onChange={(e) => updateAndRun({ circuitId: e.target.value })}
            className="w-full rounded border border-white/15 bg-[#181D28] px-2.5 py-2 text-xs text-white outline-none focus:border-[#00D2FF]"
          >
            <option value="">All Circuits</option>
            {entities.circuits.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-[minmax(120px,1fr)_minmax(100px,1fr)] gap-2">
          <div>
            <label htmlFor="vqb-era" className="block text-[10px] uppercase text-[#8494AB] mb-1">
              ERA / YEAR
            </label>
            <select
              id="vqb-era"
              value={state.eraOrYear}
              onChange={(e) => updateAndRun({ eraOrYear: e.target.value })}
              className="w-full min-w-[120px] whitespace-nowrap rounded border border-white/15 bg-[#181D28] px-2 py-2 text-xs text-white outline-none focus:border-[#00D2FF]"
            >
              <option value="all">All Time</option>
              <optgroup label="Decades">
                {DECADE_OPTIONS.map((dec) => (
                  <option key={dec} value={dec}>
                    {dec}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Specific Season">
                {YEAR_OPTIONS.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          <div>
            <label htmlFor="vqb-top-n" className="block text-[10px] uppercase text-[#8494AB] mb-1">
              TOP N
            </label>
            <select
              id="vqb-top-n"
              value={state.topN}
              onChange={(e) => updateAndRun({ topN: Number(e.target.value) as 5 | 10 | 25 | 50 })}
              className="w-full rounded border border-white/15 bg-[#181D28] px-2 py-2 text-xs text-white outline-none focus:border-[#00D2FF]"
            >
              <option value={5}>Top 5</option>
              <option value={10}>Top 10</option>
              <option value={25}>Top 25</option>
              <option value={50}>Top 50</option>
            </select>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="font-mono text-[11px] text-[#8494AB]">
          {QUESTION_TEMPLATES.find((t) => t.id === state.questionType)?.description}
        </span>
        <button
          type="submit"
          disabled={isLoading}
          className="inline-flex items-center gap-1.5 rounded bg-emerald-500 px-4 py-1.5 font-mono text-xs font-bold uppercase tracking-wider text-[#05070C] transition-colors hover:bg-emerald-400 disabled:opacity-50"
        >
          {isLoading ? 'Querying...' : 'Show Answer'}
        </button>
      </div>
    </form>
  );
};
