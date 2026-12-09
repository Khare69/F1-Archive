import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '../../../test/mocks/server';
import { configureOpenF1ThrottleMs, openF1CarDataCache } from '../../../api/openF1Client';
import {
  buildNormalizedSamplesFromOpenF1,
  buildOpenF1TelemetryComparison,
  globalOpenF1LRUCache,
} from '../openF1TelemetryBuilder';
import { UpstreamApiError } from '../../../api/liveApiSchemas';

describe('openF1TelemetryBuilder', () => {
  const mockSessionKey = 9999;
  const driverA = 1;
  const driverB = 4;

  const mockLapsA = [
    {
      session_key: mockSessionKey,
      driver_number: driverA,
      lap_number: 12,
      lap_duration: 88.5,
      date_start: '2024-07-07T14:15:00.000Z',
      duration_sector_1: 28.5,
      duration_sector_2: 36.2,
      duration_sector_3: 23.8,
      is_pit_out_lap: false,
    },
  ];

  const mockLapsB = [
    {
      session_key: mockSessionKey,
      driver_number: driverB,
      lap_number: 14,
      lap_duration: 89.1,
      date_start: '2024-07-07T14:18:00.000Z',
      duration_sector_1: 28.7,
      duration_sector_2: 36.4,
      duration_sector_3: 24.0,
      is_pit_out_lap: false,
    },
  ];

  const generateCarPoints = (driverNumber: number) =>
    Array.from({ length: 25 }, (_, i) => ({
      date: new Date(Date.UTC(2024, 6, 7, 14, 15, 0) + i * 200).toISOString(),
      driver_number: driverNumber,
      rpm: 11000 + i * 50,
      speed: 250 + (i % 5) * 15,
      n_gear: 7,
      throttle: 95,
      brake: 0,
      // Real FIA DRS codes: >= 10 (e.g. 12) = open, < 10 (8 / 0) = closed/eligible
      drs: i > 15 ? 12 : i > 10 ? 8 : 0,
    }));

  beforeEach(() => {
    globalOpenF1LRUCache.clear();
    openF1CarDataCache.clear();
    configureOpenF1ThrottleMs(0);
  });

  afterEach(() => {
    configureOpenF1ThrottleMs(350);
  });

  it('assembles a validated 200-sample live_openf1 showdown with 25 mini-sectors, FIA DRS, and metadata', async () => {
    server.use(
      http.get('https://api.openf1.org/v1/laps', ({ request }) => {
        const url = new URL(request.url);
        const drv = url.searchParams.get('driver_number');
        if (drv === '1') return HttpResponse.json(mockLapsA);
        return HttpResponse.json(mockLapsB);
      }),
      http.get('https://api.openf1.org/v1/car_data', ({ request }) => {
        const url = new URL(request.url);
        const drv = url.searchParams.get('driver_number');
        return HttpResponse.json(generateCarPoints(Number(drv)));
      }),
      http.get('https://api.openf1.org/v1/drivers', () => {
        return HttpResponse.json([
          {
            driver_number: 1,
            name_acronym: 'VER',
            full_name: 'Max VERSTAPPEN',
            team_name: 'Red Bull Racing',
            team_colour: '3671C6',
          },
          {
            driver_number: 4,
            name_acronym: 'NOR',
            full_name: 'Lando NORRIS',
            team_name: 'McLaren',
            team_colour: 'FF8000',
          },
        ]);
      })
    );

    const pack = await buildOpenF1TelemetryComparison(mockSessionKey, driverA, driverB, {
      sessionMeta: {
        year: 2024,
        circuit_short_name: 'Silverstone',
        session_name: 'Qualifying',
      },
    });

    expect(pack.provenance).toBe('live_openf1');
    expect(pack.feedAvailability).toBe('full');
    expect(pack.circuitId).toBe('silverstone');
    expect(pack.year).toBe(2024);
    expect(pack.driverA.driverCode).toBe('VER');
    expect(pack.driverA.teamColor).toBe('#3671C6');
    expect(pack.driverB.driverCode).toBe('NOR');
    expect(pack.driverA.samples.length).toBe(200);
    expect(pack.driverB.samples.length).toBe(200);
    expect(pack.miniSectors25).toHaveLength(25);
    expect(pack.miniSectors25![0].startDistanceFraction).toBe(0);
    expect(pack.miniSectors25![24].endDistanceFraction).toBe(1);
    // Earlier samples with drs=8 must decode to false; later samples with drs=12 decode to true
    expect(pack.driverA.samples[110].drs).toBe(false);
    expect(pack.driverA.samples[180].drs).toBe(true);
    expect(globalOpenF1LRUCache.size()).toBe(1);
  });

  it('integrates trapezoidal speed distance and guards dt <= 0 and totalDistance <= 0 without NaN', () => {
    // Unsorted + duplicate timestamp (dt = 0) + varying speeds
    const variablePoints = [
      { date: '2024-07-07T14:00:02.000Z', driver_number: 1, rpm: 12000, speed: 300, n_gear: 8, throttle: 100, brake: 0, drs: 12 },
      { date: '2024-07-07T14:00:00.000Z', driver_number: 1, rpm: 9000, speed: 100, n_gear: 3, throttle: 50, brake: 0, drs: 8 },
      { date: '2024-07-07T14:00:00.000Z', driver_number: 1, rpm: 9000, speed: 100, n_gear: 3, throttle: 50, brake: 0, drs: 8 },
    ];
    const { samples, totalDistanceMeters } = buildNormalizedSamplesFromOpenF1(variablePoints, 2.0);
    expect(totalDistanceMeters).toBeGreaterThan(0);
    expect(samples[0].distNorm).toBe(0);
    expect(samples[1].distNorm).toBe(0); // dt === 0 did not advance distance or NaN
    expect(samples[2].distNorm).toBe(1);
    expect(samples[2].drs).toBe(true);
    expect(samples[0].drs).toBe(false);

    // Degenerate zero-distance / identical timestamps case
    const zeroPoints = [
      { date: '2024-07-07T14:00:00.000Z', driver_number: 1, rpm: 0, speed: 0, n_gear: 0, throttle: 0, brake: 0, drs: 0 },
      { date: '2024-07-07T14:00:00.000Z', driver_number: 1, rpm: 0, speed: 0, n_gear: 0, throttle: 0, brake: 0, drs: 0 },
    ];
    const zeroRes = buildNormalizedSamplesFromOpenF1(zeroPoints, 10);
    expect(zeroRes.totalDistanceMeters).toBe(0);
    expect(zeroRes.samples.every((s) => Number.isFinite(s.distNorm) && Number.isFinite(s.timeSec))).toBe(true);
    expect(zeroRes.samples.map((s) => s.distNorm)).toEqual([0, 1]);

    // Packet dropout guard: a 20s gap at 360 km/h (100 m/s) is clamped to MAX_DROPOUT_DT_SEC (3s -> 300m, not 2000m)
    const dropoutPoints = [
      { date: '2024-07-07T14:00:00.000Z', driver_number: 1, rpm: 12000, speed: 360, n_gear: 8, throttle: 100, brake: 0, drs: 12 },
      { date: '2024-07-07T14:00:20.000Z', driver_number: 1, rpm: 12000, speed: 360, n_gear: 8, throttle: 100, brake: 0, drs: 12 },
    ];
    const dropoutRes = buildNormalizedSamplesFromOpenF1(dropoutPoints, 20);
    expect(dropoutRes.totalDistanceMeters).toBeCloseTo(300, 1);
  });

  it('serves from in-memory LRU cache on repeat requests without re-fetching', async () => {
    let fetchCount = 0;
    server.use(
      http.get('https://api.openf1.org/v1/laps', () => {
        fetchCount++;
        return HttpResponse.json(mockLapsA);
      }),
      http.get('https://api.openf1.org/v1/car_data', () => {
        return HttpResponse.json(generateCarPoints(1));
      }),
      http.get('https://api.openf1.org/v1/sessions', () => HttpResponse.json([])),
      http.get('https://api.openf1.org/v1/drivers', () => HttpResponse.json([]))
    );

    await buildOpenF1TelemetryComparison(1001, 1, 4);
    const initialFetches = fetchCount;
    expect(initialFetches).toBeGreaterThan(0);

    const cachedPack = await buildOpenF1TelemetryComparison(1001, 1, 4);
    expect(fetchCount).toBe(initialFetches);
    expect(cachedPack.slug).toBe('openf1-1001-1-vs-4');
  });

  it('strictly caps LRU cache at 10 entries, evicting the oldest entry on the 11th insert', async () => {
    server.use(
      http.get('https://api.openf1.org/v1/laps', () => HttpResponse.json(mockLapsA)),
      http.get('https://api.openf1.org/v1/car_data', () => HttpResponse.json(generateCarPoints(1))),
      http.get('https://api.openf1.org/v1/sessions', () => HttpResponse.json([])),
      http.get('https://api.openf1.org/v1/drivers', () => HttpResponse.json([]))
    );

    for (let i = 1; i <= 11; i++) {
      await buildOpenF1TelemetryComparison(2000 + i, 1, 4);
    }

    expect(globalOpenF1LRUCache.size()).toBe(10);
    expect(globalOpenF1LRUCache.get('2001_1_4')).toBeNull();
    expect(globalOpenF1LRUCache.get('2011_1_4')).not.toBeNull();
  });

  it('handles empty lap data cleanly by throwing UpstreamApiError (404)', async () => {
    server.use(
      http.get('https://api.openf1.org/v1/laps', () => {
        return HttpResponse.json([]);
      })
    );

    await expect(
      buildOpenF1TelemetryComparison(8888, 1, 4, { bypassCache: true })
    ).rejects.toThrow(UpstreamApiError);
  });

  it('handles HTTP 429 rate limiting gracefully by throwing UpstreamApiError', async () => {
    server.use(
      http.get('https://api.openf1.org/v1/laps', () => {
        return new HttpResponse('Rate limited', { status: 429 });
      })
    );

    await expect(
      buildOpenF1TelemetryComparison(7777, 1, 4, { bypassCache: true })
    ).rejects.toThrow(UpstreamApiError);
  });
});
