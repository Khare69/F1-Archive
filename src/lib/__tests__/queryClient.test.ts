import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/mocks/server';
import { createConfiguredQueryClient, isNonRetryableError, queryPersister } from '../queryClient';
import { syncArchiveFreshness } from '../archiveFreshness';
import {
  getArchiveVersion,
  setArchiveVersion,
  resetArchiveVersionForTesting,
} from '../../services/archiveDataClient';
import { ensureArchiveDataLoaded, isArchiveDataLoaded, resetArchiveStore } from '../../data/dataService';
import { sqlClient } from '../../features/historian/sqlClient';

describe('queryClient & Archive Freshness Handshake', () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetArchiveVersionForTesting();
    resetArchiveStore();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('isNonRetryableError & retry policy', () => {
    it('flags 4xx status objects and 4xx error messages as non-retryable', () => {
      expect(isNonRetryableError({ status: 404 })).toBe(true);
      expect(isNonRetryableError({ status: 429 })).toBe(true);
      expect(isNonRetryableError({ status: 500 })).toBe(false);
      expect(isNonRetryableError(new Error('Request failed with status 403'))).toBe(true);
      expect(isNonRetryableError(new Error('HTTP 400 Bad Request'))).toBe(true);
      expect(isNonRetryableError(new Error('Network timeout'))).toBe(false);
      expect(isNonRetryableError(null)).toBe(false);
    });

    it('configures QueryClient retry policy to skip 4xx and retry 5xx up to 2 times', () => {
      const client = createConfiguredQueryClient();
      const retryFn = client.getDefaultOptions().queries?.retry as (
        failureCount: number,
        error: unknown
      ) => boolean;

      expect(retryFn(0, { status: 404 })).toBe(false);
      expect(retryFn(0, new Error('503 Service Unavailable'))).toBe(true);
      expect(retryFn(1, new Error('503 Service Unavailable'))).toBe(true);
      expect(retryFn(2, new Error('503 Service Unavailable'))).toBe(false);
    });
  });

  describe('syncArchiveFreshness', () => {
    it('initializes archive version on first boot without purging cache', async () => {
      const removeSpy = vi.spyOn(queryPersister, 'removeClient').mockResolvedValue(undefined);
      const client = createConfiguredQueryClient();
      const invalidateSpy = vi.spyOn(client, 'invalidateQueries');

      const result = await syncArchiveFreshness(client);

      expect(result.status).toBe('initialized');
      expect(result.previousVersion).toBeNull();
      expect(result.currentVersion).toBeTruthy();
      expect(getArchiveVersion()).toBe(result.currentVersion);
      expect(removeSpy).not.toHaveBeenCalled();
      expect(invalidateSpy).not.toHaveBeenCalled();
    });

    it('returns unchanged when meta.json matches stored version', async () => {
      const first = await syncArchiveFreshness(createConfiguredQueryClient());
      expect(first.currentVersion).toBeTruthy();

      const removeSpy = vi.spyOn(queryPersister, 'removeClient').mockResolvedValue(undefined);
      const result = await syncArchiveFreshness(createConfiguredQueryClient());

      expect(result.status).toBe('unchanged');
      expect(result.currentVersion).toBe(first.currentVersion);
      expect(removeSpy).not.toHaveBeenCalled();
    });

    it('purges IDB cache, resets dataService + sqlClient, and invalidates archive queries on version mismatch', async () => {
      await ensureArchiveDataLoaded();
      expect(isArchiveDataLoaded()).toBe(true);

      setArchiveVersion('2025.01.0_2025-01-01T00:00:00.000Z');
      const removeSpy = vi.spyOn(queryPersister, 'removeClient').mockResolvedValue(undefined);
      const sqlResetSpy = vi.spyOn(sqlClient, 'resetForNewVersion');
      const client = createConfiguredQueryClient();
      const invalidateSpy = vi.spyOn(client, 'invalidateQueries');

      const result = await syncArchiveFreshness(client);

      expect(result.status).toBe('updated');
      expect(result.previousVersion).toBe('2025.01.0_2025-01-01T00:00:00.000Z');
      expect(result.currentVersion).not.toBe(result.previousVersion);
      expect(removeSpy).toHaveBeenCalledTimes(1);
      expect(sqlResetSpy).toHaveBeenCalledTimes(1);
      expect(invalidateSpy).toHaveBeenCalledTimes(1);
      expect(isArchiveDataLoaded()).toBe(false);
    });

    it('degrades gracefully when meta.json fetch fails offline', async () => {
      setArchiveVersion('2026.22.0_cached');
      server.use(
        http.get('*/data/index/meta.json', () => new HttpResponse(null, { status: 503 }))
      );

      const result = await syncArchiveFreshness(createConfiguredQueryClient());
      expect(result.status).toBe('error');
      expect(result.currentVersion).toBe('2026.22.0_cached');
    });
  });
});
