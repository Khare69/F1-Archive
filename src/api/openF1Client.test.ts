import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  configureOpenF1ThrottleMs,
  fetchOpenF1CarData,
  openF1CarDataCache,
  type OpenF1CarDataPoint,
} from './openF1Client';
import { UpstreamApiError } from './liveApiSchemas';

describe('OpenF1 Client (Shared Rate-Limited Client & LRU)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    openF1CarDataCache.clear();
    configureOpenF1ThrottleMs(0);
  });

  afterEach(() => {
    configureOpenF1ThrottleMs(350);
  });

  it('rejects queries missing sessionKey or driverNumber', async () => {
    await expect(
      fetchOpenF1CarData({
        sessionKey: 0,
        driverNumber: 44,
        dateStart: '2024-07-07T14:00:00Z',
        dateEnd: '2024-07-07T14:02:00Z',
      })
    ).rejects.toThrow('sessionKey and driverNumber are mandatory parameters');
  });

  it('rejects queries missing dateStart or dateEnd bounds to prevent massive downloads', async () => {
    await expect(
      fetchOpenF1CarData({
        sessionKey: 9550,
        driverNumber: 44,
        dateStart: '',
        dateEnd: '',
      })
    ).rejects.toThrow('dateStart and dateEnd time-window bounds are mandatory');
  });

  it('formats date>= and date<= operators unencoded, downsamples dense payloads, and caches in LRU', async () => {
    const mockDenseSamples: OpenF1CarDataPoint[] = Array.from({ length: 600 }, (_, i) => ({
      date: `2024-07-07T14:00:${String(Math.floor(i / 10)).padStart(2, '0')}Z`,
      driver_number: 44,
      rpm: 11000 + i,
      speed: 200 + (i % 100),
      n_gear: 7,
      throttle: 100,
      brake: 0,
      drs: 12,
    }));

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mockDenseSamples,
    });
    vi.stubGlobal('fetch', mockFetch);

    const result = await fetchOpenF1CarData({
      sessionKey: 9550,
      driverNumber: 44,
      dateStart: '2024-07-07T14:00:00Z',
      dateEnd: '2024-07-07T14:01:30Z',
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const calledUrl = String(mockFetch.mock.calls[0][0]);
    expect(calledUrl).toContain('&date>=');
    expect(calledUrl).toContain('&date<=');
    expect(calledUrl).not.toContain('date%3E%3D');
    expect(calledUrl).not.toContain('date%3C');

    expect(result.length).toBe(350);
    expect(result[0].speed).toBe(mockDenseSamples[0].speed);
    expect(result[result.length - 1].speed).toBe(mockDenseSamples[599].speed);

    const cachedResult = await fetchOpenF1CarData({
      sessionKey: 9550,
      driverNumber: 44,
      dateStart: '2024-07-07T14:00:00Z',
      dateEnd: '2024-07-07T14:01:30Z',
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(cachedResult.length).toBe(350);
  });

  it('serializes concurrent Promise.all requests without overlapping rate-limit slots', async () => {
    configureOpenF1ThrottleMs(40);
    const callTimes: number[] = [];
    const sample: OpenF1CarDataPoint = {
      date: '2024-07-07T14:00:00Z',
      driver_number: 1,
      rpm: 11000,
      speed: 290,
      n_gear: 7,
      throttle: 100,
      brake: 0,
      drs: 12,
    };

    const mockFetch = vi.fn().mockImplementation(async () => {
      callTimes.push(Date.now());
      return {
        ok: true,
        status: 200,
        json: async () => [sample],
      };
    });
    vi.stubGlobal('fetch', mockFetch);

    await Promise.all([
      fetchOpenF1CarData({
        sessionKey: 9100,
        driverNumber: 1,
        dateStart: '2024-07-07T14:00:00Z',
        dateEnd: '2024-07-07T14:01:30Z',
      }),
      fetchOpenF1CarData({
        sessionKey: 9100,
        driverNumber: 4,
        dateStart: '2024-07-07T14:00:00Z',
        dateEnd: '2024-07-07T14:01:30Z',
      }),
    ]);

    expect(callTimes).toHaveLength(2);
    expect(callTimes[1] - callTimes[0]).toBeGreaterThanOrEqual(30);
  });

  it('propagates UpstreamApiError on HTTP 429 rate limits instead of swallowing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
      })
    );

    await expect(
      fetchOpenF1CarData({
        sessionKey: 9999,
        driverNumber: 1,
        dateStart: '2024-07-07T14:00:00Z',
        dateEnd: '2024-07-07T14:01:30Z',
      })
    ).rejects.toThrow(UpstreamApiError);
  });

  it('normalizes timezone offsets to UTC Z and skips sleeping/rate-limit slot for aborted queued requests', async () => {
    configureOpenF1ThrottleMs(80);
    const sample: OpenF1CarDataPoint = {
      date: '2024-07-07T14:00:00Z',
      driver_number: 1,
      rpm: 11000,
      speed: 290,
      n_gear: 7,
      throttle: 100,
      brake: 0,
      drs: 12,
    };

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [sample],
    });
    vi.stubGlobal('fetch', mockFetch);

    const controller = new AbortController();
    const p1 = fetchOpenF1CarData({
      sessionKey: 9200,
      driverNumber: 1,
      dateStart: '2024-07-07T14:00:00+00:00',
      dateEnd: '2024-07-07T14:01:30+00:00',
    });
    const p2 = fetchOpenF1CarData({
      sessionKey: 9200,
      driverNumber: 4,
      dateStart: '2024-07-07T14:00:00Z',
      dateEnd: '2024-07-07T14:01:30Z',
      signal: controller.signal,
    });
    controller.abort();

    await p1;
    await expect(p2).rejects.toThrow(UpstreamApiError);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const calledUrl = String(mockFetch.mock.calls[0][0]);
    expect(calledUrl).toContain('2024-07-07T14%3A00%3A00.000Z');
    expect(calledUrl).not.toContain('%2B00%3A00');
  });
});
