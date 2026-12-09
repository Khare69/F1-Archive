/**
 * F1 // ARCHIVE — Archive Data Client
 * Lazy, on-demand HTTP fetching of pre-indexed F1DB datasets from /data/
 * Eliminates static generated JSON imports in client bundles, drastically lowering memory and bundle size.
 */

import { useContext } from 'react';
import { QueryClient, QueryClientContext, useQuery, type UseQueryResult } from '@tanstack/react-query';
import type {
  Driver,
  Team,
  Season,
  Circuit,
  F1DBMetadata,
  SeasonClassificationFile,
  TeammateH2HRecord
} from '../types/f1';
import type { StrategySessionData } from '../types/telemetry';
import { safeStorage } from '../utils/safeStorage';

export type SeasonClassification = SeasonClassificationFile;

export interface HistoricalRace {
  year: number;
  round: number;
  date: string;
  name: string;
  circuitId: string;
  winnerName: string | null;
  winnerConstructor: string | null;
}

export interface HistoricalBirthday {
  id: string;
  name: string;
  code: string;
  birthDate: string;
  country: string;
  championships: number;
  wins: number;
}

export interface HistoricalEventsData {
  races: HistoricalRace[];
  birthdays: HistoricalBirthday[];
}

export const ARCHIVE_VERSION_STORAGE_KEY = 'f1_archive_data_version';

export const fallbackArchiveQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      staleTime: Infinity,
      gcTime: 24 * 60 * 60 * 1000,
    },
  },
});

let activeArchiveVersion: string | null = null;
let versionHydratedFromStorage = false;

export function formatArchiveVersionTag(
  meta: Pick<F1DBMetadata, 'f1dbVersion' | 'syncedAt'>
): string {
  return `${meta.f1dbVersion}_${meta.syncedAt}`;
}

export function getArchiveVersion(): string | null {
  if (!versionHydratedFromStorage && typeof window !== 'undefined') {
    versionHydratedFromStorage = true;
    const stored = safeStorage.getItem(ARCHIVE_VERSION_STORAGE_KEY);
    if (stored) {
      activeArchiveVersion = stored;
    }
  }
  return activeArchiveVersion;
}

export function setArchiveVersion(version: string | null): void {
  versionHydratedFromStorage = true;
  activeArchiveVersion = version;
  if (typeof window !== 'undefined') {
    if (version) {
      safeStorage.setItem(ARCHIVE_VERSION_STORAGE_KEY, version);
    } else {
      safeStorage.removeItem(ARCHIVE_VERSION_STORAGE_KEY);
    }
  }
}

export function resetArchiveVersionForTesting(): void {
  activeArchiveVersion = null;
  versionHydratedFromStorage = false;
}

export interface ResolveDataUrlOptions {
  versioned?: boolean;
  version?: string | null;
}

function getBasePathPrefix(): string {
  const rawBase =
    (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
  const trimmed = rawBase.replace(/^\/+|\/+$/g, '');
  return trimmed ? `/${trimmed}` : '';
}

export function resolveDataUrl(
  relativePath: string,
  options: ResolveDataUrlOptions = {}
): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null'
      ? window.location.origin
      : 'http://localhost';
  const cleanPath = relativePath.startsWith('/') ? relativePath : `/${relativePath}`;
  const basePrefix = getBasePathPrefix();
  const baseUrl = `${origin}${basePrefix}${cleanPath}`;

  if (options.versioned === false) {
    return baseUrl;
  }

  const version = options.version !== undefined ? options.version : getArchiveVersion();
  if (!version) {
    return baseUrl;
  }

  const sep = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${sep}v=${encodeURIComponent(version)}`;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    throw new Error(`Failed to load archive data from ${url} (HTTP ${res.status})`);
  }
  return res.json();
}

// ── Lazy Loaders ──

export async function fetchDriversIndex(): Promise<Driver[]> {
  return fetchJson<Driver[]>(resolveDataUrl('/data/index/drivers.json'));
}

export async function fetchConstructorsIndex(): Promise<Team[]> {
  return fetchJson<Team[]>(resolveDataUrl('/data/index/constructors.json'));
}

export async function fetchCircuitsIndex(): Promise<Circuit[]> {
  return fetchJson<Circuit[]>(resolveDataUrl('/data/index/circuits.json'));
}

export async function fetchSeasonsIndex(): Promise<Season[]> {
  return fetchJson<Season[]>(resolveDataUrl('/data/index/seasons.json'));
}

export async function fetchArchiveMeta(options?: { noStore?: boolean }): Promise<F1DBMetadata> {
  const url = resolveDataUrl('/data/index/meta.json', { versioned: false });
  return fetchJson<F1DBMetadata>(
    url,
    options?.noStore ? { cache: 'no-store' } : undefined
  );
}

export async function fetchSeasonClassification(
  year: number | string
): Promise<SeasonClassification> {
  return fetchJson<SeasonClassification>(
    resolveDataUrl(`/data/seasons/${encodeURIComponent(String(year))}.json`)
  );
}

export async function fetchTeammatesMap(): Promise<Record<string, TeammateH2HRecord>> {
  return fetchJson<Record<string, TeammateH2HRecord>>(
    resolveDataUrl('/data/teammates.json')
  );
}

export async function fetchCircuitSpline(circuitId: string): Promise<unknown> {
  return fetchJson<unknown>(
    resolveDataUrl(`/data/circuits/${encodeURIComponent(circuitId)}.json`)
  );
}

export async function fetchHistoricalEvents(): Promise<HistoricalEventsData> {
  return fetchJson<HistoricalEventsData>(
    resolveDataUrl('/data/historical-events.json', { versioned: true })
  );
}

export async function fetchStrategySession(slug: string): Promise<StrategySessionData> {
  return fetchJson<StrategySessionData>(
    resolveDataUrl(`/data/telemetry/strategy-${encodeURIComponent(slug)}.json`)
  );
}

// ── React Query Hooks ──

export function useDriversIndex(): UseQueryResult<Driver[], Error> {
  const ctxClient = useContext(QueryClientContext);
  return useQuery(
    {
      queryKey: ['archive_drivers_index'],
      queryFn: fetchDriversIndex,
      staleTime: Infinity,
      gcTime: 24 * 60 * 60 * 1000,
    },
    ctxClient ?? fallbackArchiveQueryClient
  );
}

export function useConstructorsIndex(): UseQueryResult<Team[], Error> {
  const ctxClient = useContext(QueryClientContext);
  return useQuery(
    {
      queryKey: ['archive_constructors_index'],
      queryFn: fetchConstructorsIndex,
      staleTime: Infinity,
      gcTime: 24 * 60 * 60 * 1000,
    },
    ctxClient ?? fallbackArchiveQueryClient
  );
}

export function useCircuitsIndex(): UseQueryResult<Circuit[], Error> {
  const ctxClient = useContext(QueryClientContext);
  return useQuery(
    {
      queryKey: ['archive_circuits_index'],
      queryFn: fetchCircuitsIndex,
      staleTime: Infinity,
      gcTime: 24 * 60 * 60 * 1000,
    },
    ctxClient ?? fallbackArchiveQueryClient
  );
}

export function useSeasonsIndex(): UseQueryResult<Season[], Error> {
  const ctxClient = useContext(QueryClientContext);
  return useQuery(
    {
      queryKey: ['archive_seasons_index'],
      queryFn: fetchSeasonsIndex,
      staleTime: Infinity,
      gcTime: 24 * 60 * 60 * 1000,
    },
    ctxClient ?? fallbackArchiveQueryClient
  );
}

export function useArchiveMeta(): UseQueryResult<F1DBMetadata, Error> {
  const ctxClient = useContext(QueryClientContext);
  return useQuery(
    {
      queryKey: ['archive_meta'],
      queryFn: () => fetchArchiveMeta(),
      staleTime: Infinity,
      gcTime: 24 * 60 * 60 * 1000,
    },
    ctxClient ?? fallbackArchiveQueryClient
  );
}

export function useSeasonClassificationQuery(
  year: number | string
): UseQueryResult<SeasonClassification, Error> {
  const ctxClient = useContext(QueryClientContext);
  return useQuery(
    {
      queryKey: ['archive_season_classification', String(year)],
      queryFn: () => fetchSeasonClassification(year),
      staleTime: Infinity,
      gcTime: 24 * 60 * 60 * 1000,
      enabled: Boolean(year),
    },
    ctxClient ?? fallbackArchiveQueryClient
  );
}

export function useTeammatesMap(): UseQueryResult<Record<string, TeammateH2HRecord>, Error> {
  const ctxClient = useContext(QueryClientContext);
  return useQuery(
    {
      queryKey: ['archive_teammates_map'],
      queryFn: fetchTeammatesMap,
      staleTime: Infinity,
      gcTime: 24 * 60 * 60 * 1000,
    },
    ctxClient ?? fallbackArchiveQueryClient
  );
}

export function useHistoricalEventsQuery(): UseQueryResult<HistoricalEventsData, Error> {
  const ctxClient = useContext(QueryClientContext);
  return useQuery(
    {
      queryKey: ['archive_historical_events'],
      queryFn: fetchHistoricalEvents,
      staleTime: Infinity,
      gcTime: 24 * 60 * 60 * 1000,
    },
    ctxClient ?? fallbackArchiveQueryClient
  );
}

export function useStrategySessionQuery(
  slug: string | null | undefined
): UseQueryResult<StrategySessionData, Error> {
  const ctxClient = useContext(QueryClientContext);
  return useQuery(
    {
      queryKey: ['archive_strategy_session', slug || ''],
      queryFn: () => fetchStrategySession(slug!),
      staleTime: Infinity,
      gcTime: 24 * 60 * 60 * 1000,
      enabled: Boolean(slug),
    },
    ctxClient ?? fallbackArchiveQueryClient
  );
}
