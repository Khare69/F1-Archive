import type { QueryClient } from '@tanstack/react-query';
import {
  fetchArchiveMeta,
  formatArchiveVersionTag,
  getArchiveVersion,
  setArchiveVersion,
  fallbackArchiveQueryClient,
} from '../services/archiveDataClient';
import { resetArchiveStore } from '../data/dataService';
import { queryClient, queryPersister } from './queryClient';
import { sqlClient } from '../features/historian/sqlClient';

export interface FreshnessCheckResult {
  status: 'unchanged' | 'initialized' | 'updated' | 'error';
  previousVersion: string | null;
  currentVersion: string | null;
}

const ARCHIVE_INVALIDATION_KEYS = new Set([
  'driver_portraits_map',
  'circuit-geometry',
  'telemetry-pack',
  'telemetry-pack-catalog',
  'driverStandings',
  'constructorStandings',
  'seasonSchedule',
]);

function shouldInvalidateOnArchiveUpdate(queryKey: readonly unknown[]): boolean {
  const root = String(queryKey[0] ?? '');
  return root.startsWith('archive_') || ARCHIVE_INVALIDATION_KEYS.has(root);
}

/**
 * Checks public/data/index/meta.json with cache: 'no-store' at app boot.
 * When f1dbVersion / syncedAt changes, purges persisted IndexedDB query caches,
 * resets dataService's in-memory Maps, invalidates active archive queries, and
 * resets the SQLite-WASM worker so the updated ?v= dataset loads immediately.
 */
export async function syncArchiveFreshness(
  client: QueryClient = queryClient
): Promise<FreshnessCheckResult> {
  const previousVersion = getArchiveVersion();

  try {
    const meta = await fetchArchiveMeta({ noStore: true });
    const nextVersion = formatArchiveVersionTag(meta);
    setArchiveVersion(nextVersion);

    if (!previousVersion) {
      return {
        status: 'initialized',
        previousVersion: null,
        currentVersion: nextVersion,
      };
    }

    if (previousVersion === nextVersion) {
      return {
        status: 'unchanged',
        previousVersion,
        currentVersion: nextVersion,
      };
    }

    await queryPersister.removeClient();
    resetArchiveStore();
    sqlClient.resetForNewVersion();

    await Promise.all([
      client.invalidateQueries({
        predicate: (query) => shouldInvalidateOnArchiveUpdate(query.queryKey),
      }),
      fallbackArchiveQueryClient.invalidateQueries({
        predicate: (query) => shouldInvalidateOnArchiveUpdate(query.queryKey),
      }),
    ]);

    return {
      status: 'updated',
      previousVersion,
      currentVersion: nextVersion,
    };
  } catch {
    return {
      status: 'error',
      previousVersion,
      currentVersion: previousVersion,
    };
  }
}
