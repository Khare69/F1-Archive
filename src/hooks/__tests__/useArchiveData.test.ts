import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  useTeams,
  useDrivers,
  useCircuits,
  useSeasons,
  useF1DBMetadata,
  useArchiveStats,
} from '../useArchiveData';
import { resetArchiveStore } from '../../data/dataService';

function createWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);
}

describe('useArchiveData hooks', () => {
  beforeEach(() => {
    resetArchiveStore();
  });

  it('hydrates teams, drivers, circuits, seasons, metadata, and aggregated archive stats', async () => {
    const wrapper = createWrapper();
    const teamsHook = renderHook(() => useTeams(), { wrapper });
    const driversHook = renderHook(() => useDrivers(), { wrapper });
    const circuitsHook = renderHook(() => useCircuits(), { wrapper });
    const seasonsHook = renderHook(() => useSeasons(), { wrapper });
    const metaHook = renderHook(() => useF1DBMetadata(), { wrapper });
    const statsHook = renderHook(() => useArchiveStats(), { wrapper });

    await waitFor(() => {
      expect(teamsHook.result.current.isLoading).toBe(false);
      expect(driversHook.result.current.isLoading).toBe(false);
      expect(circuitsHook.result.current.isLoading).toBe(false);
      expect(seasonsHook.result.current.isLoading).toBe(false);
      expect(metaHook.result.current.isLoading).toBe(false);
      expect(statsHook.result.current.isLoading).toBe(false);
    });

    expect(teamsHook.result.current.data.length).toBeGreaterThan(50);
    expect(driversHook.result.current.data.length).toBeGreaterThan(800);
    expect(circuitsHook.result.current.data.length).toBeGreaterThan(70);
    expect(seasonsHook.result.current.data[0]?.year).toBe(2026);
    expect(metaHook.result.current.data.license).toBe('CC-BY-4.0');
    expect(statsHook.result.current.data.seasonsCount).toBeGreaterThanOrEqual(77);
    expect(statsHook.result.current.data.yearSpan).toContain('1950 to 2026');
  });
});
