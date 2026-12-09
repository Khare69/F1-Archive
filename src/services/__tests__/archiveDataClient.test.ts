import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/mocks/server';
import {
  resolveDataUrl,
  formatArchiveVersionTag,
  setArchiveVersion,
  getArchiveVersion,
  resetArchiveVersionForTesting,
  fetchDriversIndex,
  fetchConstructorsIndex,
  fetchCircuitsIndex,
  fetchSeasonsIndex,
  fetchArchiveMeta,
  fetchSeasonClassification,
  fetchTeammatesMap,
  fetchCircuitSpline,
  fetchHistoricalEvents,
  fetchStrategySession,
  useDriversIndex,
  useConstructorsIndex,
  useCircuitsIndex,
  useSeasonsIndex,
  useArchiveMeta,
  useSeasonClassificationQuery,
  useTeammatesMap,
  useHistoricalEventsQuery,
  useStrategySessionQuery,
} from '../archiveDataClient';

function createWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);
}

describe('archiveDataClient', () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetArchiveVersionForTesting();
  });

  afterEach(() => {
    resetArchiveVersionForTesting();
  });

  it('resolves data URLs with optional ?v= version busting and respects versioned: false', () => {
    expect(resolveDataUrl('/data/index/drivers.json')).toBe('http://localhost:3000/data/index/drivers.json');
    expect(resolveDataUrl('data/teammates.json')).toBe('http://localhost:3000/data/teammates.json');

    const tag = formatArchiveVersionTag({
      f1dbVersion: '2026.22.0',
      syncedAt: '2026-12-04T14:53:52.717Z',
    });
    setArchiveVersion(tag);
    expect(getArchiveVersion()).toBe(tag);

    expect(resolveDataUrl('/data/index/drivers.json')).toBe(
      `http://localhost:3000/data/index/drivers.json?v=${encodeURIComponent(tag)}`
    );
    expect(resolveDataUrl('/data/index/meta.json', { versioned: false })).toBe(
      'http://localhost:3000/data/index/meta.json'
    );

    setArchiveVersion(null);
    expect(getArchiveVersion()).toBeNull();
  });

  it('fetches all archive index and detail datasets cleanly', async () => {
    const [drivers, constructors, circuits, seasons, meta, s2024, teammates, spline, events, strategy] =
      await Promise.all([
        fetchDriversIndex(),
        fetchConstructorsIndex(),
        fetchCircuitsIndex(),
        fetchSeasonsIndex(),
        fetchArchiveMeta({ noStore: true }),
        fetchSeasonClassification(2024),
        fetchTeammatesMap(),
        fetchCircuitSpline('monza'),
        fetchHistoricalEvents(),
        fetchStrategySession('silverstone-2024-ham-vs-ver'),
      ]);

    expect(drivers.length).toBeGreaterThan(800);
    expect(constructors.length).toBeGreaterThan(50);
    expect(circuits.length).toBeGreaterThan(70);
    expect(seasons.length).toBeGreaterThanOrEqual(77);
    expect(meta.f1dbVersion).toBeTruthy();
    expect(s2024.year).toBe(2024);
    expect(Object.keys(teammates).length).toBeGreaterThan(0);
    expect((spline as { circuitId: string }).circuitId).toBe('monza');
    expect(events.races.length).toBeGreaterThan(0);
    expect(strategy).toBeDefined();
  });

  it('throws descriptive errors on HTTP failure', async () => {
    server.use(
      http.get('*/data/seasons/1899.json', () => new HttpResponse(null, { status: 404 }))
    );
    await expect(fetchSeasonClassification(1899)).rejects.toThrow(/HTTP 404/);
  });

  it('resolves all TanStack Query archive hooks cleanly', async () => {
    const wrapper = createWrapper();
    const dHook = renderHook(() => useDriversIndex(), { wrapper });
    const cHook = renderHook(() => useConstructorsIndex(), { wrapper });
    const ciHook = renderHook(() => useCircuitsIndex(), { wrapper });
    const sHook = renderHook(() => useSeasonsIndex(), { wrapper });
    const mHook = renderHook(() => useArchiveMeta(), { wrapper });
    const scHook = renderHook(() => useSeasonClassificationQuery(2024), { wrapper });
    const tmHook = renderHook(() => useTeammatesMap(), { wrapper });
    const heHook = renderHook(() => useHistoricalEventsQuery(), { wrapper });
    const stHook = renderHook(() => useStrategySessionQuery('silverstone-2024-ham-vs-ver'), { wrapper });

    await waitFor(() => {
      expect(dHook.result.current.isSuccess).toBe(true);
      expect(cHook.result.current.isSuccess).toBe(true);
      expect(ciHook.result.current.isSuccess).toBe(true);
      expect(sHook.result.current.isSuccess).toBe(true);
      expect(mHook.result.current.isSuccess).toBe(true);
      expect(scHook.result.current.isSuccess).toBe(true);
      expect(tmHook.result.current.isSuccess).toBe(true);
      expect(heHook.result.current.isSuccess).toBe(true);
      expect(stHook.result.current.isSuccess).toBe(true);
    });

    expect(scHook.result.current.data?.year).toBe(2024);
  });
});
