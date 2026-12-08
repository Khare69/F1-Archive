import {
  fetchOpenF1CarData,
  fetchOpenF1Drivers,
  fetchOpenF1Laps,
  fetchOpenF1SessionByKey,
  fetchOpenF1SessionsByYear,
  type OpenF1CarDataPoint,
  type OpenF1Driver,
  type OpenF1Session,
} from '../../api/openF1Client';
import { UpstreamApiError } from '../../api/liveApiSchemas';
import {
  resampleTelemetryChannel,
  type NormalizedTelemetrySample,
} from './telemetryMath';
import type { ValidatedTelemetryPack } from './telemetryPackSchema';
import type { MiniSector } from '../../types/telemetry';

export type { OpenF1Session, OpenF1Driver };

const CIRCUIT_SHORT_NAME_TO_ID: Record<string, string> = {
  silverstone: 'silverstone',
  monaco: 'monaco',
  'monte carlo': 'monaco',
  'spa-francorchamps': 'spa-francorchamps',
  spa: 'spa-francorchamps',
  monza: 'monza',
  interlagos: 'interlagos',
  'sao paulo': 'interlagos',
  austin: 'austin',
  sakhir: 'bahrain',
  bahrain: 'bahrain',
  jeddah: 'jeddah',
  melbourne: 'melbourne',
  suzuka: 'suzuka',
  shanghai: 'shanghai',
  miami: 'miami',
  imola: 'imola',
  montreal: 'montreal',
  catalunya: 'catalunya',
  barcelona: 'catalunya',
  spielberg: 'spielberg',
  hungaroring: 'hungaroring',
  budapest: 'hungaroring',
  zandvoort: 'zandvoort',
  baku: 'baku',
  singapore: 'marina-bay',
  'marina bay': 'marina-bay',
  'mexico city': 'mexico-city',
  'las vegas': 'las-vegas',
  lusail: 'lusail',
  'yas marina': 'yas-marina',
  'yas island': 'yas-marina',
  'abu dhabi': 'yas-marina',
  madrid: 'madring',
  madring: 'madring',
};

export function mapOpenF1CircuitId(circuitShortName?: string, countryName?: string): string {
  const shortClean = (circuitShortName || '').trim().toLowerCase();
  if (shortClean && CIRCUIT_SHORT_NAME_TO_ID[shortClean]) {
    return CIRCUIT_SHORT_NAME_TO_ID[shortClean];
  }
  const countryClean = (countryName || '').trim().toLowerCase();
  if (countryClean && CIRCUIT_SHORT_NAME_TO_ID[countryClean]) {
    return CIRCUIT_SHORT_NAME_TO_ID[countryClean];
  }
  return 'openf1-circuit';
}

/**
 * Bounded In-Memory LRU Cache strictly capped at 10 entries (never stored in localStorage/IDB)
 */
export class OpenF1TelemetryLRUCache {
  private capacity: number;
  private cache: Map<string, ValidatedTelemetryPack> = new Map();

  constructor(capacity = 10) {
    this.capacity = capacity;
  }

  get(key: string): ValidatedTelemetryPack | null {
    if (!this.cache.has(key)) return null;
    const item = this.cache.get(key)!;
    this.cache.delete(key);
    this.cache.set(key, item);
    return item;
  }

  set(key: string, val: ValidatedTelemetryPack): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.capacity) {
      const oldest = this.cache.keys().next().value;
      if (oldest) this.cache.delete(oldest);
    }
    this.cache.set(key, val);
  }

  size(): number {
    return this.cache.size;
  }

  clear(): void {
    this.cache.clear();
  }
}

export const globalOpenF1LRUCache = new OpenF1TelemetryLRUCache(10);

function formatSeconds(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = (sec % 60).toFixed(3);
  return `${mins}:${rem.padStart(6, '0')}`;
}

export interface BuildComparisonOptions {
  signal?: AbortSignal;
  bypassCache?: boolean;
  sessionMeta?: Partial<OpenF1Session>;
}

/**
 * Fetches sessions for a given year via the shared rate-limited OpenF1 client.
 */
export async function fetchOpenF1Sessions(
  year: number,
  signal?: AbortSignal
): Promise<OpenF1Session[]> {
  return fetchOpenF1SessionsByYear(year, signal);
}

/**
 * Sorts OpenF1 car_data points chronologically, integrates trapezoidal speed
 * over elapsed dt (guarding dt <= 0 and totalDistance <= 0), and decodes FIA DRS (>= 10).
 */
export function buildNormalizedSamplesFromOpenF1(
  carPoints: OpenF1CarDataPoint[],
  lapDurationSec: number
): { samples: NormalizedTelemetrySample[]; totalDistanceMeters: number } {
  if (carPoints.length === 0) {
    return { samples: [], totalDistanceMeters: 0 };
  }

  const sorted = carPoints
    .map((point, originalIndex) => ({
      point,
      originalIndex,
      ts: Date.parse(point.date),
    }))
    .sort((a, b) => {
      const aValid = Number.isFinite(a.ts);
      const bValid = Number.isFinite(b.ts);
      if (aValid && bValid && a.ts !== b.ts) {
        return a.ts - b.ts;
      }
      return a.originalIndex - b.originalIndex;
    });

  const firstTs = sorted[0].ts;
  const times: number[] = sorted.map((entry, idx) => {
    if (!Number.isFinite(entry.ts) || !Number.isFinite(firstTs)) {
      return (idx / Math.max(1, sorted.length - 1)) * lapDurationSec;
    }
    return Math.max(0, (entry.ts - firstTs) / 1000);
  });

  const MAX_DROPOUT_DT_SEC = 3.0;
  const distances: number[] = [0];
  for (let i = 1; i < sorted.length; i++) {
    const dt = times[i] - times[i - 1];
    if (dt > 0 && Number.isFinite(dt)) {
      const effectiveDt = Math.min(dt, MAX_DROPOUT_DT_SEC);
      const vPrev = Math.max(0, sorted[i - 1].point.speed) / 3.6;
      const vCurr = Math.max(0, sorted[i].point.speed) / 3.6;
      distances.push(distances[i - 1] + 0.5 * (vPrev + vCurr) * effectiveDt);
    } else {
      distances.push(distances[i - 1]);
    }
  }

  const totalDistance = distances[distances.length - 1] || 0;
  const totalTimeSpan = times[times.length - 1] || 0;
  const lastIdx = Math.max(1, sorted.length - 1);

  const samples: NormalizedTelemetrySample[] = sorted.map((entry, idx) => {
    const p = entry.point;
    const rawDistNorm =
      totalDistance > 0 && Number.isFinite(totalDistance)
        ? distances[idx] / totalDistance
        : idx / lastIdx;
    const distNorm = Math.max(0, Math.min(1, Number.isFinite(rawDistNorm) ? rawDistNorm : 0));

    const rawTimeSec =
      totalTimeSpan > 0 && Number.isFinite(totalTimeSpan)
        ? (times[idx] / totalTimeSpan) * lapDurationSec
        : (idx / lastIdx) * lapDurationSec;
    const timeSec = Math.max(0, Number.isFinite(rawTimeSec) ? rawTimeSec : 0);

    return {
      distNorm,
      timeSec,
      speedKmh: Math.min(390, Math.max(0, p.speed)),
      throttlePct: Math.min(100, Math.max(0, p.throttle)),
      brakePct: Math.min(100, Math.max(0, p.brake)),
      gear: Math.min(8, Math.max(0, Math.round(p.n_gear))),
      // FIA / OpenF1 DRS telemetry: codes >= 10 (10, 12, 14) indicate DRS open
      drs: p.drs >= 10,
    };
  });

  return { samples, totalDistanceMeters: totalDistance };
}

function interpolateSampleAtDistNorm(
  samples: NormalizedTelemetrySample[],
  distNorm: number
): { timeSec: number; speedKmh: number } {
  if (samples.length === 0) return { timeSec: 0, speedKmh: 0 };
  if (distNorm <= samples[0].distNorm) {
    return { timeSec: samples[0].timeSec, speedKmh: samples[0].speedKmh };
  }
  const last = samples[samples.length - 1];
  if (distNorm >= last.distNorm) {
    return { timeSec: last.timeSec, speedKmh: last.speedKmh };
  }

  for (let i = 0; i < samples.length - 1; i++) {
    const s0 = samples[i];
    const s1 = samples[i + 1];
    if (s0.distNorm <= distNorm && distNorm <= s1.distNorm) {
      const span = s1.distNorm - s0.distNorm;
      const ratio = span > 0 ? (distNorm - s0.distNorm) / span : 0;
      return {
        timeSec: s0.timeSec + ratio * (s1.timeSec - s0.timeSec),
        speedKmh: s0.speedKmh + ratio * (s1.speedKmh - s0.speedKmh),
      };
    }
  }

  return { timeSec: last.timeSec, speedKmh: last.speedKmh };
}

export function computeMiniSectors25(
  resampledA: NormalizedTelemetrySample[],
  resampledB: NormalizedTelemetrySample[]
): MiniSector[] {
  const sectors: MiniSector[] = [];
  const SECTOR_COUNT = 25;

  for (let i = 0; i < SECTOR_COUNT; i++) {
    const startDist = Number((i / SECTOR_COUNT).toFixed(4));
    const endDist = Number(((i + 1) / SECTOR_COUNT).toFixed(4));

    const startA = interpolateSampleAtDistNorm(resampledA, startDist);
    const endA = interpolateSampleAtDistNorm(resampledA, endDist);
    const startB = interpolateSampleAtDistNorm(resampledB, startDist);
    const endB = interpolateSampleAtDistNorm(resampledB, endDist);

    const sectorTimeA = endA.timeSec - startA.timeSec;
    const sectorTimeB = endB.timeSec - startB.timeSec;
    const deltaSeconds = Number((sectorTimeA - sectorTimeB).toFixed(3));
    const avgSpeedA = 0.5 * (startA.speedKmh + endA.speedKmh);
    const avgSpeedB = 0.5 * (startB.speedKmh + endB.speedKmh);
    const speedDeltaKmh = Number((avgSpeedA - avgSpeedB).toFixed(1));

    let fasterDriver: 'A' | 'B' | 'TIE' = 'TIE';
    if (deltaSeconds < -0.005) fasterDriver = 'A';
    else if (deltaSeconds > 0.005) fasterDriver = 'B';

    sectors.push({
      index: i,
      startDistanceFraction: startDist,
      endDistanceFraction: endDist,
      fasterDriver,
      deltaSeconds,
      speedDeltaKmh,
    });
  }

  return sectors;
}

function normalizeTeamColor(hex?: string | null, fallback: string = '#38BDF8'): string {
  if (!hex) return fallback;
  const clean = hex.trim().replace(/^#/, '');
  return /^[0-9a-fA-F]{6}$/.test(clean) ? `#${clean.toUpperCase()}` : fallback;
}

/**
 * Builds a validated TelemetryPack from raw OpenF1 data with 200 uniform resampled points,
 * trapezoidal distance integration, 25 mini-sectors, driver/session metadata, and LRU caching.
 */
export async function buildOpenF1TelemetryComparison(
  sessionKey: number,
  driverANumber: number,
  driverBNumber: number,
  options?: BuildComparisonOptions
): Promise<ValidatedTelemetryPack> {
  const cacheKey = `${sessionKey}_${driverANumber}_${driverBNumber}`;

  if (!options?.bypassCache) {
    const cached = globalOpenF1LRUCache.get(cacheKey);
    if (cached) return cached;
  }

  // 1. Fetch laps for both drivers via serialized OpenF1 client
  const [lapsA, lapsB] = await Promise.all([
    fetchOpenF1Laps(sessionKey, driverANumber, options?.signal),
    fetchOpenF1Laps(sessionKey, driverBNumber, options?.signal),
  ]);

  const validLapsA = lapsA.filter(
    (l) => l.lap_duration && l.lap_duration > 50 && l.lap_duration < 150 && !l.is_pit_out_lap && l.date_start
  );
  const validLapsB = lapsB.filter(
    (l) => l.lap_duration && l.lap_duration > 50 && l.lap_duration < 150 && !l.is_pit_out_lap && l.date_start
  );

  if (validLapsA.length === 0 || validLapsB.length === 0) {
    throw new UpstreamApiError(
      `No valid flying laps found for driver #${driverANumber} or #${driverBNumber} in session ${sessionKey}`,
      'HTTP_ERROR',
      { status: 404 }
    );
  }

  validLapsA.sort((a, b) => (a.lap_duration ?? 999) - (b.lap_duration ?? 999));
  validLapsB.sort((a, b) => (a.lap_duration ?? 999) - (b.lap_duration ?? 999));

  const bestLapA = validLapsA[0]!;
  const bestLapB = validLapsB[0]!;

  const startA = new Date(bestLapA.date_start!).toISOString();
  const endA = new Date(new Date(bestLapA.date_start!).getTime() + (bestLapA.lap_duration! + 1) * 1000).toISOString();

  const startB = new Date(bestLapB.date_start!).toISOString();
  const endB = new Date(new Date(bestLapB.date_start!).getTime() + (bestLapB.lap_duration! + 1) * 1000).toISOString();

  // 2. Fetch car telemetry data + best-effort driver/session metadata
  const sessionLookupPromise: Promise<Partial<OpenF1Session> | null> = options?.sessionMeta
    ? Promise.resolve(options.sessionMeta)
    : fetchOpenF1SessionByKey(sessionKey, options?.signal).catch(() => null);

  const driversLookupPromise: Promise<OpenF1Driver[]> = fetchOpenF1Drivers(
    sessionKey,
    options?.signal
  ).catch(() => []);

  const [carPointsA, carPointsB, resolvedSessionMeta, sessionDrivers] = await Promise.all([
    fetchOpenF1CarData({
      sessionKey,
      driverNumber: driverANumber,
      dateStart: startA,
      dateEnd: endA,
      signal: options?.signal,
      maxSamples: 1000,
    }),
    fetchOpenF1CarData({
      sessionKey,
      driverNumber: driverBNumber,
      dateStart: startB,
      dateEnd: endB,
      signal: options?.signal,
      maxSamples: 1000,
    }),
    sessionLookupPromise,
    driversLookupPromise,
  ]);

  if (carPointsA.length < 10 || carPointsB.length < 10) {
    throw new UpstreamApiError(
      'Insufficient car telemetry data points returned from OpenF1 for the selected laps',
      'HTTP_ERROR',
      { status: 404 }
    );
  }

  const durationA = bestLapA.lap_duration!;
  const durationB = bestLapB.lap_duration!;

  const { samples: rawSamplesA, totalDistanceMeters: integratedDistA } = buildNormalizedSamplesFromOpenF1(
    carPointsA,
    durationA
  );
  const { samples: rawSamplesB, totalDistanceMeters: integratedDistB } = buildNormalizedSamplesFromOpenF1(
    carPointsB,
    durationB
  );

  // Resample onto uniform 200-sample grid
  const GRID_SIZE = 200;
  const resampledA = resampleTelemetryChannel(rawSamplesA, GRID_SIZE);
  const resampledB = resampleTelemetryChannel(rawSamplesB, GRID_SIZE);
  const miniSectors25 = computeMiniSectors25(resampledA, resampledB);

  const driverMetaA = sessionDrivers.find((d) => d.driver_number === driverANumber);
  const driverMetaB = sessionDrivers.find((d) => d.driver_number === driverBNumber);

  const codeA = (driverMetaA?.name_acronym || `D${driverANumber}`).slice(0, 4);
  const codeB = (driverMetaB?.name_acronym || `D${driverBNumber}`).slice(0, 4);
  const nameA = driverMetaA?.full_name || driverMetaA?.broadcast_name || `Driver #${driverANumber}`;
  const nameB = driverMetaB?.full_name || driverMetaB?.broadcast_name || `Driver #${driverBNumber}`;
  const teamNameA = driverMetaA?.team_name || 'OpenF1 Entrant A';
  const teamNameB = driverMetaB?.team_name || 'OpenF1 Entrant B';
  const colorA = normalizeTeamColor(driverMetaA?.team_colour, '#38BDF8');
  const colorB = normalizeTeamColor(driverMetaB?.team_colour, '#FF8000');

  const inferredYear =
    resolvedSessionMeta?.year ||
    (bestLapA.date_start ? new Date(bestLapA.date_start).getUTCFullYear() : new Date().getUTCFullYear());
  const circuitId = mapOpenF1CircuitId(
    resolvedSessionMeta?.circuit_short_name,
    resolvedSessionMeta?.country_name
  );
  const circuitName =
    resolvedSessionMeta?.circuit_short_name ||
    resolvedSessionMeta?.country_name ||
    'OpenF1 Live Circuit';
  const sessionLabel = resolvedSessionMeta?.session_name || 'Live';

  const avgIntegratedDist =
    integratedDistA > 500 && integratedDistB > 500
      ? Math.round(0.5 * (integratedDistA + integratedDistB))
      : Math.round(integratedDistA > 500 ? integratedDistA : integratedDistB > 500 ? integratedDistB : 5500);

  const topSpeedA = Math.max(...resampledA.map((s) => s.speedKmh));
  const topSpeedB = Math.max(...resampledB.map((s) => s.speedKmh));

  const pack: ValidatedTelemetryPack = {
    slug: `openf1-${sessionKey}-${driverANumber}-vs-${driverBNumber}`,
    title: `${circuitName} ${inferredYear}: ${codeA} vs ${codeB}`,
    subtitle: `Live OpenF1 ${sessionLabel} Comparison (Lap ${bestLapA.lap_number} vs Lap ${bestLapB.lap_number})`,
    year: inferredYear,
    session: sessionLabel,
    circuitId,
    circuitName,
    lapDistanceMeters: avgIntegratedDist,
    sectorBoundaries: [0.33, 0.66, 1.0],
    miniSectors25,
    feedAvailability: 'full',
    provenance: 'live_openf1',
    driverA: {
      driverId: `driver_${driverANumber}`,
      driverCode: codeA,
      driverName: nameA,
      teamId: teamNameA.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      teamName: teamNameA,
      teamColor: colorA,
      secondaryColor: '#FFFFFF',
      lapTime: formatSeconds(durationA),
      lapTimeSeconds: durationA,
      sector1Time: bestLapA.duration_sector_1 || durationA * 0.33,
      sector2Time: bestLapA.duration_sector_2 || durationA * 0.33,
      sector3Time: bestLapA.duration_sector_3 || durationA * 0.34,
      topSpeed: Math.round(topSpeedA),
      avgSpeed: Math.round((avgIntegratedDist / durationA) * 3.6),
      samples: resampledA.map((s) => ({
        distanceFraction: s.distNorm,
        distanceMeters: s.distNorm * avgIntegratedDist,
        elapsedTime: s.timeSec,
        speed: s.speedKmh,
        throttle: s.throttlePct,
        brake: s.brakePct,
        gear: s.gear,
        drs: s.drs,
      })),
    },
    driverB: {
      driverId: `driver_${driverBNumber}`,
      driverCode: codeB,
      driverName: nameB,
      teamId: teamNameB.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      teamName: teamNameB,
      teamColor: colorB,
      secondaryColor: '#FFFFFF',
      lapTime: formatSeconds(durationB),
      lapTimeSeconds: durationB,
      sector1Time: bestLapB.duration_sector_1 || durationB * 0.33,
      sector2Time: bestLapB.duration_sector_2 || durationB * 0.33,
      sector3Time: bestLapB.duration_sector_3 || durationB * 0.34,
      topSpeed: Math.round(topSpeedB),
      avgSpeed: Math.round((avgIntegratedDist / durationB) * 3.6),
      samples: resampledB.map((s) => ({
        distanceFraction: s.distNorm,
        distanceMeters: s.distNorm * avgIntegratedDist,
        elapsedTime: s.timeSec,
        speed: s.speedKmh,
        throttle: s.throttlePct,
        brake: s.brakePct,
        gear: s.gear,
        drs: s.drs,
      })),
    },
  };

  globalOpenF1LRUCache.set(cacheKey, pack);
  return pack;
}
