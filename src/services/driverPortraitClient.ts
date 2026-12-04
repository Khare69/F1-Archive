import { useContext } from 'react';
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import { getDriverById } from '../data/dataService';
import { resolveDataUrl } from './archiveDataClient';

const fallbackQueryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: Infinity } },
});

export interface DriverPortraitEntry {
  url: string;
  sourceUrl: string;
  license: string;
}

export type DriverPortraitsMap = Record<string, DriverPortraitEntry>;

const INVALID_FRAGMENTS = [
  '.svg',
  'flag_of_',
  'question_book',
  'no_image',
  'commons-logo',
  'ambox',
  'crystal_clear',
  'gtk-',
  'symbol_',
  'padlock',
  'disambig',
];

export async function fetchDriverPortraitsMap(): Promise<DriverPortraitsMap> {
  try {
    const res = await fetch(resolveDataUrl('/data/index/driver-portraits.json'));
    if (!res.ok) return {};
    return (await res.json()) as DriverPortraitsMap;
  } catch {
    return {};
  }
}

export function useDriverPortraitsMap() {
  const ctxClient = useContext(QueryClientContext);
  return useQuery<DriverPortraitsMap>(
    {
      queryKey: ['driver_portraits_map'],
      queryFn: fetchDriverPortraitsMap,
      staleTime: Infinity,
      gcTime: 24 * 60 * 60 * 1000,
      retry: false,
    },
    ctxClient ?? fallbackQueryClient
  );
}

export function resolvePortraitFromMap(
  map: DriverPortraitsMap | undefined,
  opts: { driverId?: string; driverCode?: string | null; driverName?: string }
): DriverPortraitEntry | null {
  if (!map) return null;
  if (opts.driverId && map[opts.driverId]) return map[opts.driverId];
  if (opts.driverCode && map[opts.driverCode]) return map[opts.driverCode];

  const resolved = getDriverById(opts.driverId || opts.driverCode || opts.driverName);
  if (resolved) {
    if (map[resolved.id]) return map[resolved.id];
    if (resolved.slug && map[resolved.slug]) return map[resolved.slug];
    if (resolved.code && map[resolved.code]) return map[resolved.code];
  }
  return null;
}

function isTestOrOfflineEnvironment(): boolean {
  if (typeof window === 'undefined') return true;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test') return true;
  if (typeof process !== 'undefined' && Boolean(process.env?.VITEST)) return true;
  return false;
}

async function fetchSingleWikipediaPortrait(driverName: string): Promise<DriverPortraitEntry | null> {
  if (isTestOrOfflineEnvironment() || !driverName.trim()) return null;
  const cleanTitle = driverName.trim().replace(/\s+/g, '_');

  for (const title of [cleanTitle, `${cleanTitle}_(racing_driver)`]) {
    try {
      const res = await fetch(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
        { headers: { Accept: 'application/json' } }
      );
      if (!res.ok) continue;
      const data = (await res.json()) as {
        type?: string;
        description?: string;
        extract?: string;
        thumbnail?: { source?: string };
        content_urls?: { desktop?: { page?: string } };
      };
      if (data.type === 'disambiguation') continue;
      const blurb = `${data.description || ''} ${data.extract || ''}`.toLowerCase();
      if (
        !blurb.includes('formula one') &&
        !blurb.includes('formula 1') &&
        !blurb.includes('racing driver') &&
        !blurb.includes('grand prix')
      ) {
        continue;
      }
      const thumb = data.thumbnail?.source;
      if (!thumb || INVALID_FRAGMENTS.some((f) => thumb.toLowerCase().includes(f))) continue;
      return {
        url: thumb,
        sourceUrl:
          data.content_urls?.desktop?.page ||
          `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`,
        license: 'Wikimedia Commons / Wikipedia (CC-BY-SA)',
      };
    } catch {
      // Try next title candidate
    }
  }
  return null;
}

export function useDriverPortrait(opts: {
  driverId?: string;
  driverName: string;
  driverCode?: string | null;
  enableLiveFallback?: boolean;
}) {
  const { data: map, isFetched } = useDriverPortraitsMap();
  const indexedEntry = resolvePortraitFromMap(map, opts);

  const shouldLookupLive =
    Boolean(opts.enableLiveFallback) &&
    isFetched &&
    !indexedEntry &&
    !isTestOrOfflineEnvironment();

  const ctxClient = useContext(QueryClientContext);
  const liveQuery = useQuery<DriverPortraitEntry | null>(
    {
      queryKey: ['driver_portrait_live', opts.driverName],
      queryFn: () => fetchSingleWikipediaPortrait(opts.driverName),
      enabled: shouldLookupLive,
      staleTime: Infinity,
      gcTime: 24 * 60 * 60 * 1000,
      retry: false,
    },
    ctxClient ?? fallbackQueryClient
  );

  return indexedEntry ?? liveQuery.data ?? null;
}
