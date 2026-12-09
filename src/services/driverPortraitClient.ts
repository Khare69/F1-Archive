import { useContext } from 'react';
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import { getDriverById } from '../data/dataService';
import { useDrivers } from '../hooks/useArchiveData';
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
  'thumb.wikimedia.org',
  'utm_source=',
];

function isAllowedPortraitUrl(url?: string | null): url is string {
  if (!url || typeof url !== 'string') return false;
  const lower = url.toLowerCase();
  if (!lower.startsWith('https://')) return false;
  return !INVALID_FRAGMENTS.some((f) => lower.includes(f));
}

export async function fetchDriverPortraitsMap(): Promise<DriverPortraitsMap> {
  try {
    const res = await fetch(resolveDataUrl('/data/index/driver-portraits.json'));
    if (!res.ok) return {};
    const raw = (await res.json()) as DriverPortraitsMap;
    const filtered: DriverPortraitsMap = {};
    for (const [key, entry] of Object.entries(raw)) {
      if (entry && isAllowedPortraitUrl(entry.url)) {
        filtered[key] = entry;
      }
    }
    return filtered;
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
  const pick = (candidate?: DriverPortraitEntry) =>
    candidate && isAllowedPortraitUrl(candidate.url) ? candidate : null;

  if (opts.driverId) {
    const found = pick(map[opts.driverId]);
    if (found) return found;
  }
  if (opts.driverCode) {
    const found = pick(map[opts.driverCode]);
    if (found) return found;
  }

  const resolved = getDriverById(opts.driverId || opts.driverCode || opts.driverName);
  if (resolved) {
    return (
      pick(map[resolved.id]) ||
      (resolved.slug ? pick(map[resolved.slug]) : null) ||
      (resolved.code ? pick(map[resolved.code]) : null)
    );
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
  const cleanName = driverName.trim();

  for (const title of [cleanName, `${cleanName} (racing driver)`]) {
    try {
      const endpoint =
        `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(title)}` +
        '&prop=pageimages|info|extracts&inprop=url&exintro=1&explaintext=1&exsentences=3&pithumbsize=240&pilicense=free&redirects=1&format=json&origin=*';
      const res = await fetch(endpoint, { headers: { Accept: 'application/json' } });
      if (!res.ok) continue;
      const data = (await res.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              missing?: boolean;
              title?: string;
              extract?: string;
              fullurl?: string;
              thumbnail?: { source?: string };
            }
          >;
        };
      };
      const pages = data.query?.pages ? Object.values(data.query.pages) : [];
      const page = pages.find((p) => !p.missing && p.thumbnail?.source);
      if (!page) continue;

      const blurb = `${page.title || ''} ${page.extract || ''}`.toLowerCase();
      if (
        !blurb.includes('formula one') &&
        !blurb.includes('formula 1') &&
        !blurb.includes('racing driver') &&
        !blurb.includes('grand prix')
      ) {
        continue;
      }
      const rawThumb = page.thumbnail?.source;
      if (!rawThumb) continue;
      let thumb = rawThumb;
      try {
        const parsed = new URL(rawThumb);
        if (parsed.hostname === 'thumb.wikimedia.org') {
          parsed.hostname = 'upload.wikimedia.org';
        }
        for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) {
          parsed.searchParams.delete(key);
        }
        thumb = parsed.toString();
      } catch {
        continue;
      }
      if (!isAllowedPortraitUrl(thumb) || !thumb.startsWith('https://upload.wikimedia.org/')) continue;
      return {
        url: thumb,
        sourceUrl:
          page.fullurl ||
          `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`,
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
  useDrivers();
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
