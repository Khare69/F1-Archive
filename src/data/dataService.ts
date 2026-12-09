import type { Team, Driver, Season, Circuit, F1DBMetadata } from '../types/f1';
import {
  fetchConstructorsIndex,
  fetchDriversIndex,
  fetchSeasonsIndex,
  fetchCircuitsIndex,
  fetchArchiveMeta,
} from '../services/archiveDataClient';

/**
 * F1 // ARCHIVE — Data Service Layer
 * Lazy-hydrated abstraction layer serving historical F1DB datasets via prebuilt Map indexes.
 * Zero static JSON bundle duplication: datasets load on demand from /data/index/*.json.
 */

export const DEFAULT_F1DB_META: F1DBMetadata = {
  f1dbVersion: '2026',
  syncedAt: '',
  license: 'CC-BY-4.0',
  attribution:
    'Historical racing data curated from F1DB (https://github.com/f1db/f1db) under CC-BY-4.0 and bacinger/f1-circuits under MIT.',
  recordCounts: {
    seasons: 0,
    constructors: 0,
    drivers: 0,
    circuits: 0,
  },
};

export interface ArchiveDatasetBundle {
  teams?: Team[];
  drivers?: Driver[];
  seasons?: Season[];
  circuits?: Circuit[];
  meta?: F1DBMetadata;
}

export interface ArchiveStats {
  seasonsCount: number;
  teamsCount: number;
  driversCount: number;
  circuitsCount: number;
  totalChampionships: number;
  totalWins: number;
  totalPoles: number;
  yearSpan: string;
  f1dbVersion: string;
  syncedAt: string;
}

// Canonical Team Slug Normalizer
export function normalizeTeamLookup(id: string): string {
  const clean = id.trim().toLowerCase().replace(/[^\w-]/g, '');
  if (clean === 'red-bull' || clean === 'redbull' || clean === 'red_bull') return 'redbull';
  if (clean === 'aston-martin' || clean === 'astonmartin' || clean === 'aston') return 'astonmartin';
  if (
    clean === 'racing-bulls' ||
    clean === 'racingbulls' ||
    clean === 'rb' ||
    clean === 'alphatauri' ||
    clean === 'toro-rosso'
  ) {
    return 'rb';
  }
  if (clean === 'stake-f1' || clean === 'kick-sauber' || clean === 'sauber') return 'sauber';
  return clean;
}

// ── Internal Hydrated Store + Prebuilt O(1) Lookup Maps ──

let teamsStore: Team[] = [];
let active2026TeamsCache: Team[] = [];
let historicTeamsCache: Team[] = [];
let teamsByExactId = new Map<string, Team>();
let teamsByNormalizedId = new Map<string, Team>();
let teamsByNameLower = new Map<string, Team>();

let driversStore: Driver[] = [];
let active2026DriversCache: Driver[] = [];
let worldChampionsCache: Driver[] = [];
let driversByIdLower = new Map<string, Driver>();
let driversBySlugLower = new Map<string, Driver>();
let driversByCodeLower = new Map<string, Driver>();
let driversByNameLower = new Map<string, Driver>();
let driversByNormalizedTeam = new Map<string, Driver[]>();

let seasonsStore: Season[] = [];
let sortedSeasonsCache: Season[] = [];
let seasonsByYear = new Map<number, Season>();

let circuitsStore: Circuit[] = [];
let circuitsByIdLower = new Map<string, Circuit>();
let circuitsByNameLower = new Map<string, Circuit>();

let metaStore: F1DBMetadata = DEFAULT_F1DB_META;
let loadPromise: Promise<void> | null = null;
let loadedFlags = {
  teams: false,
  drivers: false,
  seasons: false,
  circuits: false,
  meta: false,
};

export function setTeamsData(teams: Team[]): void {
  if (teams === teamsStore && loadedFlags.teams) return;
  teamsStore = teams;
  active2026TeamsCache = teams.filter((t) => t.isActive2026);
  historicTeamsCache = teams.filter((t) => !t.isActive2026);

  const exactMap = new Map<string, Team>();
  const normMap = new Map<string, Team>();
  const nameMap = new Map<string, Team>();

  for (const t of teams) {
    const idLower = t.id.toLowerCase();
    if (!exactMap.has(idLower)) exactMap.set(idLower, t);
    const norm = normalizeTeamLookup(t.id);
    if (!normMap.has(norm)) normMap.set(norm, t);
    const nameLower = t.name.toLowerCase();
    if (!nameMap.has(nameLower)) nameMap.set(nameLower, t);
  }

  teamsByExactId = exactMap;
  teamsByNormalizedId = normMap;
  teamsByNameLower = nameMap;
  loadedFlags.teams = true;
}

export function setDriversData(drivers: Driver[]): void {
  if (drivers === driversStore && loadedFlags.drivers) return;
  driversStore = drivers;
  active2026DriversCache = drivers.filter((d) => d.isActive2026);
  worldChampionsCache = drivers
    .filter((d) => d.championships > 0)
    .sort((a, b) => b.championships - a.championships);

  const idMap = new Map<string, Driver>();
  const slugMap = new Map<string, Driver>();
  const codeMap = new Map<string, Driver>();
  const nameMap = new Map<string, Driver>();
  const teamDriversMap = new Map<string, Driver[]>();

  for (const d of drivers) {
    const idLower = d.id.toLowerCase();
    if (!idMap.has(idLower)) idMap.set(idLower, d);
    if (d.slug) {
      const slugLower = d.slug.toLowerCase();
      if (!slugMap.has(slugLower)) slugMap.set(slugLower, d);
    }
    if (d.code) {
      const codeLower = d.code.toLowerCase();
      if (!codeMap.has(codeLower)) codeMap.set(codeLower, d);
    }
    const nameLower = d.name.toLowerCase();
    if (!nameMap.has(nameLower)) nameMap.set(nameLower, d);

    const teamKey = normalizeTeamLookup(d.teamId);
    const bucket = teamDriversMap.get(teamKey);
    if (bucket) {
      bucket.push(d);
    } else {
      teamDriversMap.set(teamKey, [d]);
    }
  }

  driversByIdLower = idMap;
  driversBySlugLower = slugMap;
  driversByCodeLower = codeMap;
  driversByNameLower = nameMap;
  driversByNormalizedTeam = teamDriversMap;
  loadedFlags.drivers = true;
}

export function setSeasonsData(seasons: Season[]): void {
  if (seasons === seasonsStore && loadedFlags.seasons) return;
  seasonsStore = seasons;
  sortedSeasonsCache = [...seasons].sort((a, b) => b.year - a.year);
  const yearMap = new Map<number, Season>();
  for (const s of seasons) {
    yearMap.set(s.year, s);
  }
  seasonsByYear = yearMap;
  loadedFlags.seasons = true;
}

export function setCircuitsData(circuits: Circuit[]): void {
  if (circuits === circuitsStore && loadedFlags.circuits) return;
  circuitsStore = circuits;
  const idMap = new Map<string, Circuit>();
  const nameMap = new Map<string, Circuit>();
  for (const c of circuits) {
    const idLower = c.id.toLowerCase();
    if (!idMap.has(idLower)) idMap.set(idLower, c);
    const nameLower = c.name.toLowerCase();
    if (!nameMap.has(nameLower)) nameMap.set(nameLower, c);
  }
  circuitsByIdLower = idMap;
  circuitsByNameLower = nameMap;
  loadedFlags.circuits = true;
}

export function setF1DBMetadata(meta: F1DBMetadata): void {
  metaStore = meta;
  loadedFlags.meta = true;
}

export function hydrateArchiveStore(bundle: ArchiveDatasetBundle): void {
  if (bundle.teams) setTeamsData(bundle.teams);
  if (bundle.drivers) setDriversData(bundle.drivers);
  if (bundle.seasons) setSeasonsData(bundle.seasons);
  if (bundle.circuits) setCircuitsData(bundle.circuits);
  if (bundle.meta) setF1DBMetadata(bundle.meta);
}

export function resetArchiveStore(): void {
  teamsStore = [];
  active2026TeamsCache = [];
  historicTeamsCache = [];
  teamsByExactId = new Map();
  teamsByNormalizedId = new Map();
  teamsByNameLower = new Map();

  driversStore = [];
  active2026DriversCache = [];
  worldChampionsCache = [];
  driversByIdLower = new Map();
  driversBySlugLower = new Map();
  driversByCodeLower = new Map();
  driversByNameLower = new Map();
  driversByNormalizedTeam = new Map();

  seasonsStore = [];
  sortedSeasonsCache = [];
  seasonsByYear = new Map();

  circuitsStore = [];
  circuitsByIdLower = new Map();
  circuitsByNameLower = new Map();

  metaStore = DEFAULT_F1DB_META;
  loadPromise = null;
  loadedFlags = {
    teams: false,
    drivers: false,
    seasons: false,
    circuits: false,
    meta: false,
  };
}

export function isArchiveDataLoaded(): boolean {
  return (
    loadedFlags.teams &&
    loadedFlags.drivers &&
    loadedFlags.seasons &&
    loadedFlags.circuits &&
    loadedFlags.meta
  );
}

export async function ensureArchiveDataLoaded(forceRefresh = false): Promise<void> {
  if (!forceRefresh && isArchiveDataLoaded()) {
    return;
  }
  if (!forceRefresh && loadPromise) {
    return loadPromise;
  }

  loadPromise = Promise.all([
    fetchConstructorsIndex(),
    fetchDriversIndex(),
    fetchSeasonsIndex(),
    fetchCircuitsIndex(),
    fetchArchiveMeta(),
  ])
    .then(([teams, drivers, seasons, circuits, meta]) => {
      hydrateArchiveStore({ teams, drivers, seasons, circuits, meta });
    })
    .catch((err) => {
      loadPromise = null;
      throw err;
    });

  return loadPromise;
}

// ── Shared Pure Lookup Helpers (for React hooks + non-React modules) ──

export function findTeamInMap(
  id: string | undefined,
  exactMap: Map<string, Team> = teamsByExactId,
  normalizedMap: Map<string, Team> = teamsByNormalizedId,
  nameMap: Map<string, Team> = teamsByNameLower
): Team | undefined {
  if (!id) return undefined;
  const rawClean = id.trim().toLowerCase();
  const normalized = normalizeTeamLookup(id);
  return (
    exactMap.get(rawClean) ||
    exactMap.get(normalized) ||
    normalizedMap.get(normalized) ||
    nameMap.get(rawClean)
  );
}

export function buildTeamLookupMaps(teams: Team[]): {
  exactMap: Map<string, Team>;
  normalizedMap: Map<string, Team>;
  nameMap: Map<string, Team>;
} {
  const exactMap = new Map<string, Team>();
  const normalizedMap = new Map<string, Team>();
  const nameMap = new Map<string, Team>();
  for (const t of teams) {
    const idLower = t.id.toLowerCase();
    if (!exactMap.has(idLower)) exactMap.set(idLower, t);
    const norm = normalizeTeamLookup(t.id);
    if (!normalizedMap.has(norm)) normalizedMap.set(norm, t);
    const nameLower = t.name.toLowerCase();
    if (!nameMap.has(nameLower)) nameMap.set(nameLower, t);
  }
  return { exactMap, normalizedMap, nameMap };
}

export function computeArchiveStats(
  seasons: Season[],
  teams: Team[],
  drivers: Driver[],
  circuits: Circuit[],
  meta: F1DBMetadata
): ArchiveStats {
  const sorted = [...seasons].sort((a, b) => b.year - a.year);
  const totalChampionships = teams.reduce((acc, t) => acc + (t.championships || 0), 0);
  const totalWins = drivers.reduce((acc, d) => acc + (d.wins || 0), 0);
  const totalPoles = teams.reduce((acc, t) => acc + (t.polePositions || 0), 0);

  return {
    seasonsCount: sorted.length,
    teamsCount: teams.length,
    driversCount: drivers.length,
    circuitsCount: circuits.length,
    totalChampionships,
    totalWins,
    totalPoles,
    yearSpan: `${sorted[sorted.length - 1]?.year || 1950} to ${sorted[0]?.year || 2026}`,
    f1dbVersion: meta.f1dbVersion,
    syncedAt: meta.syncedAt,
  };
}

// ── Team Queries ──

export function getAllTeams(): Team[] {
  return teamsStore;
}

export function getActive2026Teams(): Team[] {
  return active2026TeamsCache;
}

export function getHistoricTeams(): Team[] {
  return historicTeamsCache;
}

export function getTeamById(id?: string): Team | undefined {
  return findTeamInMap(id);
}

export function getTeamDrivers(teamId?: string): Driver[] {
  if (!teamId) return [];
  const normalized = normalizeTeamLookup(teamId);
  return driversByNormalizedTeam.get(normalized) ?? [];
}

/** Get all seasons where a specific team won the Constructors' Championship */
export function getSeasonsWonByTeam(teamId: string): Season[] {
  const normalized = normalizeTeamLookup(teamId);
  return getAllSeasons().filter((s) => {
    if (!s.championTeamId) return false;
    return normalizeTeamLookup(s.championTeamId) === normalized;
  });
}

// ── Driver Queries ──

export function getAllDrivers(): Driver[] {
  return driversStore;
}

export function getActive2026Drivers(): Driver[] {
  return active2026DriversCache;
}

export function getWorldChampions(): Driver[] {
  return worldChampionsCache;
}

export function getDriverById(id?: string): Driver | undefined {
  if (!id) return undefined;
  const cleanId = id.trim().toLowerCase();
  return (
    driversByIdLower.get(cleanId) ||
    driversBySlugLower.get(cleanId) ||
    driversByCodeLower.get(cleanId) ||
    driversByNameLower.get(cleanId)
  );
}

/** Get all seasons where a specific driver won the Drivers' Championship */
export function getSeasonsWonByDriver(driverId: string): Season[] {
  const driver = getDriverById(driverId);
  if (!driver) return [];

  const targetId = driver.id.toLowerCase();
  const targetSlug = driver.slug?.toLowerCase() || targetId;
  const targetName = driver.name.toLowerCase();

  return getAllSeasons().filter((s) => {
    if (s.championDriverId) {
      const champId = s.championDriverId.toLowerCase();
      if (champId === targetId || champId === targetSlug) return true;
    }
    return s.championDriver.toLowerCase() === targetName;
  });
}

/** Get the team object for a given driver */
export function getTeamForDriver(driverId: string): Team | undefined {
  const driver = getDriverById(driverId);
  if (!driver) return undefined;
  return getTeamById(driver.teamId);
}

// ── Season Queries ──

export function getAllSeasons(): Season[] {
  return sortedSeasonsCache;
}

export function getSeasonByYear(yearInput?: string | number): Season | undefined {
  if (!yearInput) return undefined;
  const numericYear = typeof yearInput === 'number' ? yearInput : parseInt(yearInput, 10);
  if (isNaN(numericYear)) return undefined;
  return seasonsByYear.get(numericYear);
}

// ── Circuit Queries ──

export function getAllCircuits(): Circuit[] {
  return circuitsStore;
}

export function getCircuitById(id?: string): Circuit | undefined {
  if (!id) return undefined;
  const cleanId = id.trim().toLowerCase();

  // Handle aliases like 'madrid' -> 'madring'
  if (cleanId === 'madrid') {
    const mad = circuitsByIdLower.get('madring') || circuitsByIdLower.get('madrid');
    if (mad) return mad;
  }

  return (
    circuitsByIdLower.get(cleanId) ||
    circuitsByNameLower.get(cleanId) ||
    circuitsStore.find((c) => c.name.toLowerCase().includes(cleanId))
  );
}

// ── Metadata & Aggregated Stats ──

export function getF1DBMetadata(): F1DBMetadata {
  return metaStore;
}

export function getArchiveStats(): ArchiveStats {
  return computeArchiveStats(
    sortedSeasonsCache,
    teamsStore,
    driversStore,
    circuitsStore,
    metaStore
  );
}

// ── Live F1 REST API Connectors ──
export {
  fetchDriverStandings,
  fetchConstructorStandings,
  fetchSeasonSchedule,
} from '../api/jolpicaClient';
