import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

const DRIVERS_INDEX_PATH = path.join(ROOT_DIR, 'public', 'data', 'index', 'drivers.json');
const OUTPUT_PORTRAITS_PATH = path.join(ROOT_DIR, 'public', 'data', 'index', 'driver-portraits.json');
const CACHE_DIR = path.join(ROOT_DIR, 'scripts', '.cache');
const CACHE_PATH = path.join(CACHE_DIR, 'driver-portraits-cache.json');

const USER_AGENT =
  'F1ArchivePortraitIndexer/1.1 (https://github.com/Khare69/F1-Archive; educational-archive)';

export const DriverPortraitEntrySchema = z.object({
  url: z.string().url(),
  sourceUrl: z.string().url(),
  license: z.string().min(1),
});

export type DriverPortraitEntry = z.infer<typeof DriverPortraitEntrySchema>;

export const DriverPortraitsMapSchema = z.record(z.string(), DriverPortraitEntrySchema);
export type DriverPortraitsMap = z.infer<typeof DriverPortraitsMapSchema>;

export interface DriverIndexRecord {
  id: string;
  slug?: string;
  code?: string | null;
  name: string;
  wins: number;
  championships: number;
  starts?: number;
  isActive2026?: boolean;
  isLegend?: boolean;
}

const INVALID_URL_FRAGMENTS = [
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
  'replace_this_image',
  'p_vip.svg',
  'crystal_128',
];

export function isValidPortraitUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed.startsWith('https://') && !trimmed.startsWith('http://')) return false;
  const lower = trimmed.toLowerCase();
  return !INVALID_URL_FRAGMENTS.some((frag) => lower.includes(frag));
}

export function normalizeThumbnailWidth(url: string, maxWidth = 320): string {
  return url.replace(/\/(\d+)px-([^/]+)$/, (_m, widthStr, filename) => {
    const w = parseInt(widthStr, 10);
    const target = Number.isFinite(w) && w > 0 ? Math.min(w, maxWidth) : maxWidth;
    return `/${target}px-${filename}`;
  });
}

export function buildWikipediaTitleCandidates(name: string): string[] {
  const clean = name.trim().replace(/\s+/g, '_');
  if (!clean) return [];
  return [clean, `${clean}_(racing_driver)`];
}

export function selectTargetDrivers(
  drivers: DriverIndexRecord[],
  allTimeLimit = 150
): DriverIndexRecord[] {
  const byId = new Map<string, DriverIndexRecord>();

  for (const d of drivers) {
    if (d.isActive2026 || d.championships > 0 || d.isLegend) {
      byId.set(d.id, d);
    }
  }

  const topAllTime = [...drivers]
    .sort(
      (a, b) =>
        b.wins - a.wins ||
        b.championships - a.championships ||
        (b.starts ?? 0) - (a.starts ?? 0) ||
        a.name.localeCompare(b.name)
    )
    .slice(0, allTimeLimit);

  for (const d of topAllTime) {
    if (!byId.has(d.id)) {
      byId.set(d.id, d);
    }
  }

  return Array.from(byId.values());
}

interface WikiSummaryResponse {
  type?: string;
  description?: string;
  extract?: string;
  thumbnail?: {
    source?: string;
    width?: number;
    height?: number;
  };
  content_urls?: {
    desktop?: { page?: string };
  };
}

function isRacingPersonSummary(data: WikiSummaryResponse): boolean {
  if (!data || data.type === 'disambiguation') return false;
  const text = `${data.description || ''} ${data.extract || ''}`.toLowerCase();
  return (
    text.includes('formula one') ||
    text.includes('formula 1') ||
    text.includes('racing driver') ||
    text.includes('race car driver') ||
    text.includes('racecar driver') ||
    text.includes('grand prix') ||
    text.includes('motorsport')
  );
}

async function fetchPortraitForDriver(
  driver: DriverIndexRecord
): Promise<DriverPortraitEntry | null> {
  const candidates = buildWikipediaTitleCandidates(driver.name);

  for (const title of candidates) {
    const endpoint = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`;
    try {
      const res = await fetch(endpoint, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
      });
      if (!res.ok) continue;

      const data = (await res.json()) as WikiSummaryResponse;
      if (!isRacingPersonSummary(data)) continue;

      const thumbUrl = data.thumbnail?.source;
      if (!isValidPortraitUrl(thumbUrl)) continue;

      const normalizedUrl = normalizeThumbnailWidth(thumbUrl!, 320);
      const sourceUrl =
        data.content_urls?.desktop?.page ||
        `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`;

      return {
        url: normalizedUrl,
        sourceUrl,
        license: 'CC-BY-SA',
      };
    } catch {
      // Try next candidate
    }
  }

  return null;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runSyncPortraits(): Promise<DriverPortraitsMap> {
  if (!fs.existsSync(DRIVERS_INDEX_PATH)) {
    throw new Error(`Missing drivers index at ${DRIVERS_INDEX_PATH}`);
  }

  const allDrivers = JSON.parse(fs.readFileSync(DRIVERS_INDEX_PATH, 'utf-8')) as DriverIndexRecord[];
  const targets = selectTargetDrivers(allDrivers, 100);

  let cache: Record<string, DriverPortraitEntry | null> = {};
  if (fs.existsSync(CACHE_PATH)) {
    try {
      cache = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf-8'));
    } catch {
      cache = {};
    }
  }

  const pending = targets.filter((d) => !(d.id in cache));
  console.log(
    `[sync:portraits] Target drivers: ${targets.length} | Cached: ${targets.length - pending.length} | Fetching: ${pending.length}`
  );

  // Polite worker pool (concurrency <= 4, 120ms spacing per slot)
  const concurrency = 4;
  let cursor = 0;

  async function worker() {
    while (cursor < pending.length) {
      const idx = cursor++;
      const driver = pending[idx];
      const entry = await fetchPortraitForDriver(driver);
      cache[driver.id] = entry;
      if ((idx + 1) % 25 === 0 || idx === pending.length - 1) {
        console.log(`[sync:portraits] Progress: ${idx + 1}/${pending.length}`);
      }
      await sleep(120);
    }
  }

  if (pending.length > 0) {
    await Promise.all(Array.from({ length: Math.min(concurrency, pending.length) }, () => worker()));
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2), 'utf-8');
  }

  const outputMap: DriverPortraitsMap = {};
  for (const d of targets) {
    const entry = cache[d.id];
    if (entry && isValidPortraitUrl(entry.url)) {
      outputMap[d.id] = { ...entry, license: 'CC-BY-SA' };
    }
  }

  const validated = DriverPortraitsMapSchema.parse(outputMap);
  const serialized = JSON.stringify(validated);
  fs.writeFileSync(OUTPUT_PORTRAITS_PATH, serialized, 'utf-8');

  const sizeKB = (Buffer.byteLength(serialized, 'utf-8') / 1024).toFixed(2);
  console.log(
    `[sync:portraits] Saved ${Object.keys(validated).length} verified portraits to public/data/index/driver-portraits.json (${sizeKB} KB)`
  );
  return validated;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runSyncPortraits().catch((err) => {
    console.error('[sync:portraits] Failed:', err);
    process.exit(1);
  });
}
