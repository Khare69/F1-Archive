import { useQuery } from '@tanstack/react-query';
import type {
  LiveDriverStanding,
  LiveConstructorStanding,
  RaceScheduleRound,
  QueryMetadata,
  SeasonClassificationFile,
  Season,
  Circuit
} from '../types/f1';
import { HISTORICAL_BEST_N } from '../features/analytics/whatIfScoring';
import { fetchValidatedJson } from './httpClient';
import {
  JolpicaDriverStandingsEnvelopeSchema,
  JolpicaConstructorStandingsEnvelopeSchema,
  JolpicaRaceScheduleEnvelopeSchema
} from './liveApiSchemas';

const JOLPICA_BASE_URL = 'https://api.jolpi.ca/ergast/f1';
const QUERY_STALE_TIME_MS = 5 * 60 * 1000; // 5 minutes
const QUERY_GC_TIME_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Retained as a no-op export for callers/tests; caching is delegated to TanStack Query.
 */
export function clearApiCache(): void {
  // Intentionally empty: TanStack Query manages query freshness and invalidation.
}

export interface DriverStandingsPayload {
  standings: LiveDriverStanding[];
  season: string;
  round: string;
}

export interface ConstructorStandingsPayload {
  standings: LiveConstructorStanding[];
  season: string;
  round: string;
}

export interface RaceSchedulePayload {
  races: RaceScheduleRound[];
  season: string;
}

export type DriverStandingsResponse = QueryMetadata<DriverStandingsPayload>;
export type ConstructorStandingsResponse = QueryMetadata<ConstructorStandingsPayload>;
export type RaceScheduleResponse = QueryMetadata<RaceSchedulePayload>;

function resolveUrl(relativePath: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost';
  const clean = relativePath.startsWith('/') ? relativePath : `/${relativePath}`;
  return `${origin}${clean}`;
}

async function resolveArchiveYear(
  requestedYear: string,
  apiSeasonHint?: string | null,
  signal?: AbortSignal
): Promise<string | null> {
  if (/^\d{4}$/.test(requestedYear)) {
    return requestedYear;
  }

  if (requestedYear !== 'current') {
    if (apiSeasonHint && /^\d{4}$/.test(apiSeasonHint)) {
      return apiSeasonHint;
    }
    return null;
  }

  try {
    const res = await fetch(resolveUrl('/data/index/seasons.json'), { signal });
    if (res.ok) {
      const seasons = (await res.json()) as Season[];
      if (Array.isArray(seasons) && seasons.length > 0) {
        const sorted = [...seasons].sort((a, b) => b.year - a.year);
        return String(sorted[0].year);
      }
    }
  } catch {
    // Ignore and fall back to hint if provided
  }

  if (apiSeasonHint && /^\d{4}$/.test(apiSeasonHint)) {
    return apiSeasonHint;
  }
  return String(new Date().getUTCFullYear());
}

async function loadArchiveSeasonFile(
  requestedYear: string,
  apiSeasonHint?: string | null,
  signal?: AbortSignal
): Promise<SeasonClassificationFile | null> {
  const targetYear = await resolveArchiveYear(requestedYear, apiSeasonHint, signal);
  if (!targetYear) return null;

  try {
    const res = await fetch(resolveUrl(`/data/seasons/${targetYear}.json`), { signal });
    if (!res.ok) return null;
    return (await res.json()) as SeasonClassificationFile;
  } catch {
    return null;
  }
}

async function loadCircuitsLookup(signal?: AbortSignal): Promise<Map<string, Circuit>> {
  const map = new Map<string, Circuit>();
  try {
    const res = await fetch(resolveUrl('/data/index/circuits.json'), { signal });
    if (!res.ok) return map;
    const circuits = (await res.json()) as Circuit[];
    for (const c of circuits) {
      map.set(c.id.toLowerCase(), c);
    }
  } catch {
    // Non-fatal; schedule falls back to round circuitId
  }
  return map;
}

function deriveDriverStandingsFromSeason(seasonFile: SeasonClassificationFile): {
  standings: LiveDriverStanding[];
  lastCompletedRound: number;
} {
  const bestN = HISTORICAL_BEST_N[seasonFile.year];
  const drivers = new Map<
    string,
    {
      driverId: string;
      driverName: string;
      driverCode: string;
      constructorId: string;
      constructorName: string;
      raceScores: number[];
      sprintPoints: number;
      wins: number;
    }
  >();

  let lastCompletedRound = 0;

  for (const round of seasonFile.rounds) {
    if (round.isCancelled) continue;
    if (round.results.length > 0 && round.round > lastCompletedRound) {
      lastCompletedRound = round.round;
    }

    for (const res of round.results) {
      let acc = drivers.get(res.driverId);
      if (!acc) {
        acc = {
          driverId: res.driverId,
          driverName: res.driverName,
          driverCode: res.driverCode || res.driverId.slice(0, 3).toUpperCase(),
          constructorId: res.constructorId,
          constructorName: res.constructorName || res.constructorId,
          raceScores: [],
          sprintPoints: 0,
          wins: 0
        };
        drivers.set(res.driverId, acc);
      }
      acc.raceScores.push(res.points);
      if (res.finishPosition === 1) acc.wins += 1;
      if (res.constructorId) {
        acc.constructorId = res.constructorId;
        acc.constructorName = res.constructorName || res.constructorId;
      }
    }

    if (round.hasSprint && round.sprintResults) {
      for (const sres of round.sprintResults) {
        let acc = drivers.get(sres.driverId);
        if (!acc) {
          acc = {
            driverId: sres.driverId,
            driverName: sres.driverName,
            driverCode: sres.driverCode || sres.driverId.slice(0, 3).toUpperCase(),
            constructorId: sres.constructorId,
            constructorName: sres.constructorName || sres.constructorId,
            raceScores: [],
            sprintPoints: 0,
            wins: 0
          };
          drivers.set(sres.driverId, acc);
        }
        acc.sprintPoints += sres.points;
      }
    }
  }

  const list: LiveDriverStanding[] = Array.from(drivers.values())
    .map((d) => {
      let racePts = d.raceScores.reduce((sum, p) => sum + p, 0);
      if (bestN && bestN > 0 && d.raceScores.length > bestN) {
        racePts = [...d.raceScores]
          .sort((a, b) => b - a)
          .slice(0, bestN)
          .reduce((sum, p) => sum + p, 0);
      }
      const totalPts = Math.round((racePts + d.sprintPoints) * 100) / 100;
      return {
        position: 0,
        points: totalPts,
        wins: d.wins,
        driverId: d.driverId,
        driverName: d.driverName,
        driverCode: d.driverCode,
        permanentNumber: '',
        nationality: '',
        constructorId: d.constructorId,
        constructorName: d.constructorName
      };
    })
    .sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.wins !== a.wins) return b.wins - a.wins;
      return a.driverName.localeCompare(b.driverName);
    });

  list.forEach((d, idx) => {
    d.position = idx + 1;
  });

  return { standings: list, lastCompletedRound };
}

function deriveConstructorStandingsFromSeason(seasonFile: SeasonClassificationFile): {
  standings: LiveConstructorStanding[];
  lastCompletedRound: number;
} {
  const constructors = new Map<
    string,
    {
      constructorId: string;
      constructorName: string;
      points: number;
      wins: number;
    }
  >();

  let lastCompletedRound = 0;

  for (const round of seasonFile.rounds) {
    if (round.isCancelled) continue;
    if (round.results.length > 0 && round.round > lastCompletedRound) {
      lastCompletedRound = round.round;
    }

    for (const res of round.results) {
      let acc = constructors.get(res.constructorId);
      if (!acc) {
        acc = {
          constructorId: res.constructorId,
          constructorName: res.constructorName || res.constructorId,
          points: 0,
          wins: 0
        };
        constructors.set(res.constructorId, acc);
      }
      acc.points += res.points;
      if (res.finishPosition === 1) acc.wins += 1;
    }

    if (round.hasSprint && round.sprintResults) {
      for (const sres of round.sprintResults) {
        let acc = constructors.get(sres.constructorId);
        if (!acc) {
          acc = {
            constructorId: sres.constructorId,
            constructorName: sres.constructorName || sres.constructorId,
            points: 0,
            wins: 0
          };
          constructors.set(sres.constructorId, acc);
        }
        acc.points += sres.points;
      }
    }
  }

  const list: LiveConstructorStanding[] = Array.from(constructors.values())
    .map((c) => ({
      position: 0,
      points: Math.round(c.points * 100) / 100,
      wins: c.wins,
      constructorId: c.constructorId,
      constructorName: c.constructorName,
      nationality: ''
    }))
    .sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.wins !== a.wins) return b.wins - a.wins;
      return a.constructorName.localeCompare(b.constructorName);
    });

  list.forEach((c, idx) => {
    c.position = idx + 1;
  });

  return { standings: list, lastCompletedRound };
}

/**
 * Fetch Live Drivers Championship Standings
 */
export async function fetchDriverStandings(
  year = 'current',
  signal?: AbortSignal
): Promise<DriverStandingsResponse> {
  try {
    const json = await fetchValidatedJson(
      `${JOLPICA_BASE_URL}/${year}/driverStandings.json?limit=30`,
      JolpicaDriverStandingsEnvelopeSchema,
      { signal }
    );

    const list = json.MRData?.StandingsTable?.StandingsLists?.[0];
    const total = parseInt(json.MRData?.total || '0', 10);
    const rawStandings = list?.DriverStandings || [];

    if (total === 0 || rawStandings.length === 0) {
      const apiSeason = list?.season || json.MRData?.StandingsTable?.season;
      const archiveSeason = await loadArchiveSeasonFile(year, apiSeason, signal);
      if (archiveSeason) {
        const derived = deriveDriverStandingsFromSeason(archiveSeason);
        if (derived.standings.length > 0) {
          return {
            data: {
              standings: derived.standings,
              season: String(archiveSeason.year),
              round: derived.lastCompletedRound > 0 ? String(derived.lastCompletedRound) : 'Pre-Season'
            },
            source: 'fallback',
            updatedAt: Date.now()
          };
        }
      }

      return {
        data: {
          standings: [],
          season: apiSeason || (year === 'current' ? String(new Date().getUTCFullYear()) : year),
          round: 'Offline'
        },
        source: 'offline',
        updatedAt: Date.now(),
        error: 'Live standings empty and no matching archive snapshot available.'
      };
    }

    const standings: LiveDriverStanding[] = rawStandings.map((s) => {
      const driver = s.Driver;
      const constructors = s.Constructors;
      return {
        position: s.position,
        points: s.points,
        wins: s.wins,
        driverId: driver.driverId,
        driverName: `${driver.givenName} ${driver.familyName}`.trim(),
        driverCode: driver.code || driver.familyName.substring(0, 3).toUpperCase(),
        permanentNumber: driver.permanentNumber != null ? String(driver.permanentNumber) : '',
        nationality: driver.nationality || '',
        constructorId: constructors?.[0]?.constructorId || '',
        constructorName: constructors?.[0]?.name || ''
      };
    });

    return {
      data: {
        standings,
        season: list?.season || year,
        round: list?.round || '1'
      },
      source: 'live',
      updatedAt: Date.now()
    };
  } catch (err) {
    console.warn('Jolpica API Driver Standings fetch failed, attempting F1DB archive fallback:', err);
    const archiveSeason = await loadArchiveSeasonFile(year, null, signal);
    const errorMsg = err instanceof Error ? err.message : 'Network error';

    if (archiveSeason) {
      const derived = deriveDriverStandingsFromSeason(archiveSeason);
      if (derived.standings.length > 0) {
        return {
          data: {
            standings: derived.standings,
            season: String(archiveSeason.year),
            round: derived.lastCompletedRound > 0 ? String(derived.lastCompletedRound) : 'Archive'
          },
          source: 'fallback',
          updatedAt: Date.now(),
          error: errorMsg
        };
      }
    }

    return {
      data: {
        standings: [],
        season: year === 'current' ? String(new Date().getUTCFullYear()) : year,
        round: 'Offline'
      },
      source: 'offline',
      updatedAt: Date.now(),
      error: errorMsg
    };
  }
}

/**
 * Fetch Live Constructors Championship Standings
 */
export async function fetchConstructorStandings(
  year = 'current',
  signal?: AbortSignal
): Promise<ConstructorStandingsResponse> {
  try {
    const json = await fetchValidatedJson(
      `${JOLPICA_BASE_URL}/${year}/constructorStandings.json?limit=20`,
      JolpicaConstructorStandingsEnvelopeSchema,
      { signal }
    );

    const list = json.MRData?.StandingsTable?.StandingsLists?.[0];
    const total = parseInt(json.MRData?.total || '0', 10);
    const rawStandings = list?.ConstructorStandings || [];

    if (total === 0 || rawStandings.length === 0) {
      const apiSeason = list?.season || json.MRData?.StandingsTable?.season;
      const archiveSeason = await loadArchiveSeasonFile(year, apiSeason, signal);
      if (archiveSeason) {
        const derived = deriveConstructorStandingsFromSeason(archiveSeason);
        if (derived.standings.length > 0) {
          return {
            data: {
              standings: derived.standings,
              season: String(archiveSeason.year),
              round: derived.lastCompletedRound > 0 ? String(derived.lastCompletedRound) : 'Pre-Season'
            },
            source: 'fallback',
            updatedAt: Date.now()
          };
        }
      }

      return {
        data: {
          standings: [],
          season: apiSeason || (year === 'current' ? String(new Date().getUTCFullYear()) : year),
          round: 'Offline'
        },
        source: 'offline',
        updatedAt: Date.now(),
        error: 'Live constructor standings empty and no matching archive snapshot available.'
      };
    }

    const standings: LiveConstructorStanding[] = rawStandings.map((s) => {
      const constructor = s.Constructor;
      return {
        position: s.position,
        points: s.points,
        wins: s.wins,
        constructorId: constructor.constructorId,
        constructorName: constructor.name,
        nationality: constructor.nationality || ''
      };
    });

    return {
      data: {
        standings,
        season: list?.season || year,
        round: list?.round || '1'
      },
      source: 'live',
      updatedAt: Date.now()
    };
  } catch (err) {
    console.warn('Jolpica API Constructor Standings fetch failed, attempting F1DB archive fallback:', err);
    const archiveSeason = await loadArchiveSeasonFile(year, null, signal);
    const errorMsg = err instanceof Error ? err.message : 'Network error';

    if (archiveSeason) {
      const derived = deriveConstructorStandingsFromSeason(archiveSeason);
      if (derived.standings.length > 0) {
        return {
          data: {
            standings: derived.standings,
            season: String(archiveSeason.year),
            round: derived.lastCompletedRound > 0 ? String(derived.lastCompletedRound) : 'Archive'
          },
          source: 'fallback',
          updatedAt: Date.now(),
          error: errorMsg
        };
      }
    }

    return {
      data: {
        standings: [],
        season: year === 'current' ? String(new Date().getUTCFullYear()) : year,
        round: 'Offline'
      },
      source: 'offline',
      updatedAt: Date.now(),
      error: errorMsg
    };
  }
}

/**
 * Fetch Official Race Schedule
 */
export async function fetchSeasonSchedule(
  year = 'current',
  signal?: AbortSignal
): Promise<RaceScheduleResponse> {
  try {
    const json = await fetchValidatedJson(
      `${JOLPICA_BASE_URL}/${year}.json`,
      JolpicaRaceScheduleEnvelopeSchema,
      { signal }
    );

    const rawRaces = json.MRData?.RaceTable?.Races || [];
    const total = parseInt(json.MRData?.total || '0', 10);

    if (total === 0 || rawRaces.length === 0) {
      const apiSeason = json.MRData?.RaceTable?.season;
      const archiveSeason = await loadArchiveSeasonFile(year, apiSeason, signal);
      if (archiveSeason && archiveSeason.rounds.length > 0) {
        const circuitsMap = await loadCircuitsLookup(signal);
        const races: RaceScheduleRound[] = archiveSeason.rounds.map((r) => {
          const circuit = circuitsMap.get(r.circuitId.toLowerCase());
          return {
            round: r.round,
            raceName: r.name,
            circuitName: circuit?.name || r.circuitId,
            locality: circuit?.city || '',
            country: circuit?.country || '',
            date: r.date,
          };
        });
        return {
          data: {
            races,
            season: String(archiveSeason.year)
          },
          source: 'fallback',
          updatedAt: Date.now()
        };
      }

      return {
        data: {
          races: [],
          season: apiSeason || (year === 'current' ? String(new Date().getUTCFullYear()) : year)
        },
        source: 'offline',
        updatedAt: Date.now(),
        error: 'Live race schedule empty and no matching archive snapshot available.'
      };
    }

    const races: RaceScheduleRound[] = rawRaces.map((r) => {
      const circuit = r.Circuit;
      const location = circuit.Location;
      return {
        round: parseInt(String(r.round), 10) || 0,
        raceName: String(r.raceName || ''),
        circuitName: String(circuit.circuitName || ''),
        locality: location.locality || '',
        country: location.country || '',
        date: String(r.date || ''),
        time: r.time != null ? String(r.time) : undefined,
        url: undefined
      };
    });

    return {
      data: {
        races,
        season: json.MRData?.RaceTable?.season || year
      },
      source: 'live',
      updatedAt: Date.now()
    };
  } catch (err) {
    console.warn('Jolpica API Schedule fetch failed, attempting F1DB archive fallback:', err);
    const archiveSeason = await loadArchiveSeasonFile(year, null, signal);
    const errorMsg = err instanceof Error ? err.message : 'Network error';

    if (archiveSeason && archiveSeason.rounds.length > 0) {
      const circuitsMap = await loadCircuitsLookup(signal);
      const races: RaceScheduleRound[] = archiveSeason.rounds.map((r) => {
        const circuit = circuitsMap.get(r.circuitId.toLowerCase());
        return {
          round: r.round,
          raceName: r.name,
          circuitName: circuit?.name || r.circuitId,
          locality: circuit?.city || '',
          country: circuit?.country || '',
          date: r.date,
        };
      });
      return {
        data: {
          races,
          season: String(archiveSeason.year)
        },
        source: 'fallback',
        updatedAt: Date.now(),
        error: errorMsg
      };
    }

    return {
      data: {
        races: [],
        season: year === 'current' ? String(new Date().getUTCFullYear()) : year
      },
      source: 'offline',
      updatedAt: Date.now(),
      error: errorMsg
    };
  }
}

// ── TanStack Query Hooks ──

export function useDriverStandingsQuery(year = 'current') {
  return useQuery({
    queryKey: ['driverStandings', year],
    queryFn: ({ signal }) => fetchDriverStandings(year, signal),
    staleTime: QUERY_STALE_TIME_MS,
    gcTime: QUERY_GC_TIME_MS,
    refetchOnWindowFocus: true,
  });
}

export function useConstructorStandingsQuery(year = 'current') {
  return useQuery({
    queryKey: ['constructorStandings', year],
    queryFn: ({ signal }) => fetchConstructorStandings(year, signal),
    staleTime: QUERY_STALE_TIME_MS,
    gcTime: QUERY_GC_TIME_MS,
    refetchOnWindowFocus: true,
  });
}

export function useSeasonScheduleQuery(year = 'current') {
  return useQuery({
    queryKey: ['seasonSchedule', year],
    queryFn: ({ signal }) => fetchSeasonSchedule(year, signal),
    staleTime: QUERY_STALE_TIME_MS,
    gcTime: QUERY_GC_TIME_MS,
    refetchOnWindowFocus: true,
  });
}
