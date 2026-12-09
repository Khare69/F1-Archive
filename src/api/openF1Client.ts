/**
 * F1 // ARCHIVE — OpenF1 Client (Shared Rate-Limited Client & LRU Cache)
 * Enforces:
 * 1. Mandatory query parameter bounds (session_key, driver_number, and lap time window)
 * 2. Serialized promise-queue rate-limiting guard (< 3 req/s throttle window)
 * 3. Bounded In-Memory LRU cache (max 8 entries) — never polluting localStorage
 * 4. Automatic sample downsampling (max 350 points) and request timeout
 * 5. Actionable UpstreamApiError propagation (never swallowing 429/TIMEOUT)
 */

import { z } from 'zod';
import { fetchValidatedJson } from './httpClient';
import { UpstreamApiError } from './liveApiSchemas';

export interface OpenF1CarDataPoint {
  date: string;
  driver_number: number;
  rpm: number;
  speed: number;
  n_gear: number;
  throttle: number;
  brake: number;
  drs: number;
}

export interface OpenF1LocationPoint {
  date: string;
  driver_number: number;
  x: number;
  y: number;
  z: number;
}

export interface OpenF1QueryOptions {
  sessionKey: number;
  driverNumber: number;
  lapNumber?: number;
  dateStart: string; // Mandatory lap-start time window
  dateEnd: string;   // Mandatory lap-end time window
  timeoutMs?: number;
  signal?: AbortSignal;
  maxSamples?: number;
}

export const OPENF1_BASE_URL = 'https://api.openf1.org/v1';
const CACHE_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours
const MAX_SAMPLES_PER_LAP = 350;
const DEFAULT_TIMEOUT_MS = 8000;

export const OpenF1CarDataPointSchema = z.object({
  date: z.string(),
  driver_number: z.coerce.number().finite(),
  rpm: z.coerce.number().finite(),
  speed: z.coerce.number().finite(),
  n_gear: z.coerce.number().finite(),
  throttle: z.coerce.number().finite(),
  brake: z.coerce.number().finite(),
  drs: z.coerce.number().finite(),
});

export const OpenF1SessionSchema = z.object({
  session_key: z.coerce.number().finite(),
  session_name: z.string(),
  date_start: z.string(),
  date_end: z.string(),
  circuit_short_name: z.string().optional(),
  country_name: z.string().optional(),
  year: z.coerce.number().finite(),
});

export const OpenF1LapSchema = z.object({
  session_key: z.coerce.number().finite(),
  driver_number: z.coerce.number().finite(),
  lap_number: z.coerce.number().finite(),
  lap_duration: z.coerce.number().finite().nullable().optional(),
  date_start: z.string().nullable().optional(),
  duration_sector_1: z.coerce.number().finite().nullable().optional(),
  duration_sector_2: z.coerce.number().finite().nullable().optional(),
  duration_sector_3: z.coerce.number().finite().nullable().optional(),
  is_pit_out_lap: z.boolean().nullable().optional(),
});

export const OpenF1DriverSchema = z.object({
  driver_number: z.coerce.number().finite(),
  broadcast_name: z.string().nullable().optional(),
  full_name: z.string().nullable().optional(),
  name_acronym: z.string().nullable().optional(),
  team_name: z.string().nullable().optional(),
  team_colour: z.string().nullable().optional(),
});

export type OpenF1Session = z.infer<typeof OpenF1SessionSchema>;
export type OpenF1Lap = z.infer<typeof OpenF1LapSchema>;
export type OpenF1Driver = z.infer<typeof OpenF1DriverSchema>;

// Bounded In-Memory LRU Cache (Max 8 entries) to safeguard origin localStorage
class InMemoryLRUCache<T> {
  private capacity: number;
  private cache: Map<string, { timestamp: number; data: T }> = new Map();

  constructor(capacity = 8) {
    this.capacity = capacity;
  }

  get(key: string, ttlMs: number): T | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.timestamp > ttlMs) {
      this.cache.delete(key);
      return null;
    }
    this.cache.delete(key);
    this.cache.set(key, entry);
    return entry.data;
  }

  set(key: string, data: T): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.capacity) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }
    this.cache.set(key, { timestamp: Date.now(), data });
  }

  clear(): void {
    this.cache.clear();
  }
}

export const openF1CarDataCache = new InMemoryLRUCache<OpenF1CarDataPoint[]>(8);

let minRequestIntervalMs = 350; // Protect free-tier rate limit (max 3 req/sec)
let lastRequestTimestamp = 0;
let throttleQueue: Promise<void> = Promise.resolve();

/**
 * Configures the minimum request interval (primarily for deterministic unit test speed).
 */
export function configureOpenF1ThrottleMs(ms: number): void {
  minRequestIntervalMs = Math.max(0, ms);
  lastRequestTimestamp = 0;
}

function createAbortError(url?: string): UpstreamApiError {
  return new UpstreamApiError(
    url ? `Request aborted by caller at ${url}` : 'Request aborted by caller',
    'ABORTED',
    url ? { url } : undefined
  );
}

/**
 * Normalizes ISO timestamps with explicit numeric offsets (e.g. `+00:00`) to UTC `Z`
 * so unencoded query strings never contain raw `+` characters (interpreted as spaces).
 */
export function normalizeOpenF1Timestamp(timestamp: string): string {
  const trimmed = timestamp.trim();
  if (/Z$/i.test(trimmed)) return trimmed;
  if (/[+-]\d{2}:?\d{2}$/.test(trimmed)) {
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  return trimmed;
}

/**
 * Serialized promise-queue throttle ensuring concurrent callers reserve
 * non-overlapping time slots without racing on lastRequestTimestamp.
 * Respects AbortSignal so cancelled requests do not sleep or consume rate-limit slots.
 */
export function throttleOpenF1Request(signal?: AbortSignal, url?: string): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError(url));
  }
  if (minRequestIntervalMs <= 0) {
    return Promise.resolve();
  }

  const next = throttleQueue.then(
    () =>
      new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
          reject(createAbortError(url));
          return;
        }

        const wait = Math.max(0, minRequestIntervalMs - (Date.now() - lastRequestTimestamp));
        if (wait <= 0) {
          lastRequestTimestamp = Date.now();
          resolve();
          return;
        }

        const onAbort = () => {
          clearTimeout(timeoutId);
          reject(createAbortError(url));
        };

        const timeoutId = setTimeout(() => {
          signal?.removeEventListener('abort', onAbort);
          lastRequestTimestamp = Date.now();
          resolve();
        }, wait);
        signal?.addEventListener('abort', onAbort, { once: true });
      })
  );

  throttleQueue = next.catch(() => {});
  return next;
}

/**
 * Shared OpenF1 JSON fetcher routed through the serialized rate-limit queue.
 */
export async function fetchOpenF1Endpoint<T>(
  url: string,
  schema: z.ZodType<T>,
  options: { signal?: AbortSignal; timeoutMs?: number; maxRetries?: number } = {}
): Promise<T> {
  await throttleOpenF1Request(options.signal, url);
  return fetchValidatedJson(url, schema, {
    signal: options.signal,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    maxRetries: options.maxRetries ?? 0,
  });
}

/**
 * Downsamples dense OpenF1 telemetry to a bounded number of samples while preserving endpoints.
 */
function downsampleCarData(samples: OpenF1CarDataPoint[], maxPoints: number): OpenF1CarDataPoint[] {
  if (samples.length <= maxPoints) return samples;

  const result: OpenF1CarDataPoint[] = [];
  const step = (samples.length - 1) / (maxPoints - 1);

  for (let i = 0; i < maxPoints; i++) {
    const index = Math.min(samples.length - 1, Math.round(i * step));
    result.push(samples[index]);
  }

  return result;
}

/**
 * Fetches bounded car telemetry data from OpenF1 with explicit comparison operators (`date>=`, `date<=`),
 * serialized throttling, timeout, and LRU memory caching. Propagates UpstreamApiError on failure.
 */
export async function fetchOpenF1CarData(
  options: OpenF1QueryOptions
): Promise<OpenF1CarDataPoint[]> {
  const {
    sessionKey,
    driverNumber,
    dateStart,
    dateEnd,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    signal,
    maxSamples = MAX_SAMPLES_PER_LAP,
  } = options;

  if (!sessionKey || !driverNumber) {
    throw new Error('[OpenF1] sessionKey and driverNumber are mandatory parameters.');
  }

  if (!dateStart || !dateEnd) {
    throw new Error('[OpenF1] dateStart and dateEnd time-window bounds are mandatory to prevent large downloads.');
  }

  const normalizedStart = normalizeOpenF1Timestamp(dateStart);
  const normalizedEnd = normalizeOpenF1Timestamp(dateEnd);

  const cacheKey = `openf1_car_${sessionKey}_${driverNumber}_${normalizedStart}_${normalizedEnd}_${maxSamples}`;
  const cached = openF1CarDataCache.get(cacheKey, CACHE_TTL_MS);
  if (cached) {
    return cached;
  }

  // Build query explicitly so comparison operators >= and <= are never percent-encoded into date%3E%3D=
  const url =
    `${OPENF1_BASE_URL}/car_data?session_key=${encodeURIComponent(sessionKey)}` +
    `&driver_number=${encodeURIComponent(driverNumber)}` +
    `&date>=${encodeURIComponent(normalizedStart)}` +
    `&date<=${encodeURIComponent(normalizedEnd)}`;

  const rawData = await fetchOpenF1Endpoint(url, z.array(OpenF1CarDataPointSchema), {
    timeoutMs,
    signal,
    maxRetries: 0,
  });

  const downsampled = downsampleCarData(rawData, maxSamples);
  openF1CarDataCache.set(cacheKey, downsampled);
  return downsampled;
}

export async function fetchOpenF1SessionsByYear(
  year: number,
  signal?: AbortSignal
): Promise<OpenF1Session[]> {
  const url = `${OPENF1_BASE_URL}/sessions?year=${encodeURIComponent(year)}`;
  return fetchOpenF1Endpoint(url, z.array(OpenF1SessionSchema), { signal });
}

export async function fetchOpenF1SessionByKey(
  sessionKey: number,
  signal?: AbortSignal
): Promise<OpenF1Session | null> {
  const url = `${OPENF1_BASE_URL}/sessions?session_key=${encodeURIComponent(sessionKey)}`;
  const rows = await fetchOpenF1Endpoint(url, z.array(OpenF1SessionSchema), { signal });
  return rows[0] ?? null;
}

export async function fetchOpenF1Laps(
  sessionKey: number,
  driverNumber: number,
  signal?: AbortSignal
): Promise<OpenF1Lap[]> {
  const url = `${OPENF1_BASE_URL}/laps?session_key=${encodeURIComponent(sessionKey)}&driver_number=${encodeURIComponent(driverNumber)}`;
  return fetchOpenF1Endpoint(url, z.array(OpenF1LapSchema), { signal });
}

export async function fetchOpenF1Drivers(
  sessionKey: number,
  signal?: AbortSignal
): Promise<OpenF1Driver[]> {
  const url = `${OPENF1_BASE_URL}/drivers?session_key=${encodeURIComponent(sessionKey)}`;
  return fetchOpenF1Endpoint(url, z.array(OpenF1DriverSchema), { signal });
}
