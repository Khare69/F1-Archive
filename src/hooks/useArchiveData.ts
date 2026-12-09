import { useMemo } from 'react';
import {
  useConstructorsIndex,
  useDriversIndex,
  useCircuitsIndex,
  useSeasonsIndex,
  useArchiveMeta,
} from '../services/archiveDataClient';
import {
  DEFAULT_F1DB_META,
  computeArchiveStats,
  setTeamsData,
  setDriversData,
  setCircuitsData,
  setSeasonsData,
  setF1DBMetadata,
  getTeamById,
  getDriverById,
  getCircuitById,
  getSeasonByYear,
  getF1DBMetadata,
  type ArchiveStats,
} from '../data/dataService';
import type { Team, Driver, Circuit, Season, F1DBMetadata } from '../types/f1';

export interface ArchiveQueryResult<T> {
  data: T;
  isLoading: boolean;
  isError: boolean;
  error?: Error | null;
}

/**
 * useTeams
 * Lazy-loads constructors index via TanStack Query and hydrates prebuilt Map lookups.
 */
export function useTeams(): ArchiveQueryResult<Team[]> {
  const query = useConstructorsIndex();
  const data = useMemo(() => {
    const list = query.data ?? [];
    if (query.data) {
      setTeamsData(list);
    }
    return list;
  }, [query.data]);

  return {
    data,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
  };
}

/**
 * useDrivers
 * Lazy-loads drivers index via TanStack Query and hydrates prebuilt Map lookups.
 */
export function useDrivers(): ArchiveQueryResult<Driver[]> {
  const query = useDriversIndex();
  const data = useMemo(() => {
    const list = query.data ?? [];
    if (query.data) {
      setDriversData(list);
    }
    return list;
  }, [query.data]);

  return {
    data,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
  };
}

/**
 * useCircuits
 * Lazy-loads circuits index via TanStack Query and hydrates prebuilt Map lookups.
 */
export function useCircuits(): ArchiveQueryResult<Circuit[]> {
  const query = useCircuitsIndex();
  const data = useMemo(() => {
    const list = query.data ?? [];
    if (query.data) {
      setCircuitsData(list);
    }
    return list;
  }, [query.data]);

  return {
    data,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
  };
}

/**
 * useSeasons
 * Lazy-loads seasons index via TanStack Query, sorts descending by year, and hydrates Map lookups.
 */
export function useSeasons(): ArchiveQueryResult<Season[]> {
  const query = useSeasonsIndex();
  const data = useMemo(() => {
    if (!query.data) return [];
    setSeasonsData(query.data);
    return [...query.data].sort((a, b) => b.year - a.year);
  }, [query.data]);

  return {
    data,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
  };
}

/**
 * useF1DBMetadata
 * Lazy-loads ETL sync metadata and F1DB version.
 */
export function useF1DBMetadata(): ArchiveQueryResult<F1DBMetadata> {
  const query = useArchiveMeta();
  const data = useMemo(() => {
    if (!query.data) return DEFAULT_F1DB_META;
    setF1DBMetadata(query.data);
    return query.data;
  }, [query.data]);

  return {
    data,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
  };
}

/**
 * useArchiveStats
 * Aggregates archive statistics reactively once all index datasets resolve.
 */
export function useArchiveStats(): ArchiveQueryResult<ArchiveStats> {
  const teams = useTeams();
  const drivers = useDrivers();
  const circuits = useCircuits();
  const seasons = useSeasons();
  const meta = useF1DBMetadata();

  const isLoading =
    teams.isLoading ||
    drivers.isLoading ||
    circuits.isLoading ||
    seasons.isLoading ||
    meta.isLoading;

  const isError =
    teams.isError ||
    drivers.isError ||
    circuits.isError ||
    seasons.isError ||
    meta.isError;

  const error =
    teams.error ||
    drivers.error ||
    circuits.error ||
    seasons.error ||
    meta.error;

  const data = useMemo(
    () =>
      computeArchiveStats(
        seasons.data,
        teams.data,
        drivers.data,
        circuits.data,
        meta.data
      ),
    [seasons.data, teams.data, drivers.data, circuits.data, meta.data]
  );

  return { data, isLoading, isError, error };
}

export {
  getTeamById,
  getDriverById,
  getCircuitById,
  getSeasonByYear,
  getF1DBMetadata,
};
