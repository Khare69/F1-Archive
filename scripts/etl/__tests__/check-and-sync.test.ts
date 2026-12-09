import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkAndSync, parseCliArgs, DEFAULT_COOLDOWN_MS } from '../check-and-sync';
import { ElevationService } from '../elevation';
import { projectTrackCoordinatesWithElevation, readExistingCircuitElevation } from '../transform';

function createTempWorkspace(opts: {
  metaVersion?: string;
  hasBrowserDb?: boolean;
  hasSourceSqlite?: boolean;
  cachedTag?: string;
  lastCheckMs?: number;
} = {}): string {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'f1-gatekeeper-'));
  const indexDir = path.join(tmpRoot, 'public', 'data', 'index');
  const cacheDir = path.join(tmpRoot, 'scripts', '.cache');
  fs.mkdirSync(indexDir, { recursive: true });
  fs.mkdirSync(cacheDir, { recursive: true });

  if (opts.metaVersion) {
    fs.writeFileSync(
      path.join(indexDir, 'meta.json'),
      JSON.stringify({ f1dbVersion: opts.metaVersion }),
      'utf-8'
    );
  }
  if (opts.hasBrowserDb) {
    fs.writeFileSync(path.join(tmpRoot, 'public', 'data', 'f1db-browser.sqlite'), 'sqlite', 'utf-8');
  }
  if (opts.hasSourceSqlite) {
    fs.writeFileSync(path.join(cacheDir, 'f1db.sqlite'), 'raw-sqlite', 'utf-8');
  }
  if (opts.cachedTag) {
    fs.writeFileSync(path.join(cacheDir, '.f1db-release-tag'), `${opts.cachedTag}\n`, 'utf-8');
  }
  if (opts.lastCheckMs !== undefined) {
    fs.writeFileSync(path.join(cacheDir, '.last-freshness-check'), `${opts.lastCheckMs}\n`, 'utf-8');
  }
  return tmpRoot;
}

describe('check-and-sync gatekeeper', () => {
  const tempDirs: string[] = [];

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('parses CLI flags cleanly and rejects invalid --mode values', () => {
    expect(parseCliArgs(['--mode=dev'])).toEqual({ mode: 'dev', skipElevationFetch: undefined });
    expect(parseCliArgs(['--mode=build', '--skip-elevation-fetch'])).toEqual({
      mode: 'build',
      skipElevationFetch: true,
    });
    expect(() => parseCliArgs(['--mode=invalid'])).toThrow(/Invalid --mode/);
  });

  it('bypasses all checks immediately when skipDataSync is enabled (SKIP_DATA_SYNC=1)', async () => {
    const rootDir = createTempWorkspace({ metaVersion: '2026.22.0', hasBrowserDb: false });
    tempDirs.push(rootDir);

    const fetchLatestTag = vi.fn();
    const runSyncData = vi.fn();
    const runBuildBrowserDb = vi.fn();

    const res = await checkAndSync(
      { mode: 'build', rootDir, skipDataSync: true },
      { fetchLatestTag, runSyncData, runBuildBrowserDb }
    );

    expect(res).toEqual({ action: 'skipped', reason: 'SKIP_DATA_SYNC', localVersion: '2026.22.0' });
    expect(fetchLatestTag).not.toHaveBeenCalled();
    expect(runSyncData).not.toHaveBeenCalled();
    expect(runBuildBrowserDb).not.toHaveBeenCalled();
  });

  it('skips GitHub API call in dev mode while inside the 6-hour cooldown window', async () => {
    const nowMs = 1_700_000_000_000;
    const rootDir = createTempWorkspace({
      metaVersion: '2026.22.0',
      hasBrowserDb: true,
      lastCheckMs: nowMs - 60_000,
    });
    tempDirs.push(rootDir);

    const fetchLatestTag = vi.fn();
    const res = await checkAndSync(
      { mode: 'dev', rootDir, skipDataSync: false, cooldownMs: DEFAULT_COOLDOWN_MS },
      { fetchLatestTag, now: () => nowMs }
    );

    expect(res).toEqual({ action: 'up-to-date', reason: 'cooldown', localVersion: '2026.22.0' });
    expect(fetchLatestTag).not.toHaveBeenCalled();
  });

  it('triggers sync when GitHub release tag is newer than local meta.json', async () => {
    const nowMs = 1_700_000_000_000;
    const rootDir = createTempWorkspace({
      metaVersion: '2026.22.0',
      hasBrowserDb: true,
      lastCheckMs: nowMs - DEFAULT_COOLDOWN_MS - 1000,
    });
    tempDirs.push(rootDir);

    const runSyncData = vi.fn();
    const res = await checkAndSync(
      { mode: 'dev', rootDir, skipDataSync: false, skipElevationFetch: true },
      {
        fetchLatestTag: async () => '2026.23.0',
        runSyncData,
        now: () => nowMs,
      }
    );

    expect(res).toEqual({
      action: 'synced',
      reason: 'stale-version',
      localVersion: '2026.22.0',
      latestTag: '2026.23.0',
    });
    expect(runSyncData).toHaveBeenCalledWith({ rootDir, skipElevationFetch: true });
    const stamp = fs.readFileSync(path.join(rootDir, 'scripts', '.cache', '.last-freshness-check'), 'utf-8').trim();
    expect(stamp).toBe(String(nowMs));
  });

  it('rebuilds browser SQLite DB from cached f1db.sqlite in build mode when JSONs are up to date', async () => {
    const rootDir = createTempWorkspace({
      metaVersion: '2026.22.0',
      hasBrowserDb: false,
      hasSourceSqlite: true,
      cachedTag: '2026.22.0',
    });
    tempDirs.push(rootDir);

    const runBuildBrowserDb = vi.fn();
    const runSyncData = vi.fn();

    const res = await checkAndSync(
      { mode: 'build', rootDir, skipDataSync: false },
      {
        fetchLatestTag: async () => '2026.22.0',
        runBuildBrowserDb,
        runSyncData,
      }
    );

    expect(res).toEqual({
      action: 'built-db',
      reason: 'missing-browser-db',
      localVersion: '2026.22.0',
      latestTag: '2026.22.0',
    });
    expect(runBuildBrowserDb).toHaveBeenCalledTimes(1);
    expect(runSyncData).not.toHaveBeenCalled();
  });

  it('uses SQLite-only rebuild path in build mode when meta.json matches latest and source cache is missing', async () => {
    const rootDir = createTempWorkspace({
      metaVersion: '2026.22.0',
      hasBrowserDb: false,
      hasSourceSqlite: false,
    });
    tempDirs.push(rootDir);

    const extractSourceSqlite = vi.fn(async () => {});
    const runBuildBrowserDb = vi.fn();
    const runSyncData = vi.fn();

    const res = await checkAndSync(
      { mode: 'build', rootDir, skipDataSync: false, skipElevationFetch: true },
      {
        fetchLatestTag: async () => '2026.22.0',
        extractSourceSqlite,
        runBuildBrowserDb,
        runSyncData,
      }
    );

    expect(res).toEqual({
      action: 'built-db',
      reason: 'missing-browser-db-sqlite-only',
      localVersion: '2026.22.0',
      latestTag: '2026.22.0',
    });
    expect(extractSourceSqlite).toHaveBeenCalledWith({
      cacheDir: path.join(rootDir, 'scripts', '.cache'),
      releaseTag: '2026.22.0',
    });
    expect(runBuildBrowserDb).toHaveBeenCalledTimes(1);
    expect(runSyncData).not.toHaveBeenCalled();
  });

  it('degrades gracefully offline in dev mode but throws in build mode when browser DB is missing', async () => {
    const rootDir = createTempWorkspace({ metaVersion: '2026.22.0', hasBrowserDb: false });
    tempDirs.push(rootDir);

    const devRes = await checkAndSync(
      { mode: 'dev', rootDir, skipDataSync: false },
      { fetchLatestTag: async () => null }
    );
    expect(devRes.action).toBe('offline-skip');

    await expect(
      checkAndSync(
        { mode: 'build', rootDir, skipDataSync: false },
        { fetchLatestTag: async () => null }
      )
    ).rejects.toThrow(/public\/data\/f1db-browser\.sqlite is missing/);
  });

  it('marks uncached skip-network elevation lookups unavailable instead of zeroing as SRTM and preserves real disk SRTM data', async () => {
    const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'f1-elev-cache-'));
    const circuitsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'f1-elev-circuits-'));
    tempDirs.push(cacheDir, circuitsDir);

    const elevationService = new ElevationService(cacheDir, { skipNetwork: true });
    const coords: [number, number][] = [
      [5.971, 50.437],
      [5.972, 50.438],
      [5.973, 50.437],
      [5.971, 50.436],
    ];
    const projected = await projectTrackCoordinatesWithElevation(coords, elevationService);

    expect(projected.elevationSource).toBe('unavailable');
    expect(projected.elevationMinM).toBeNull();
    expect(projected.elevationMaxM).toBeNull();
    expect(projected.elevationDeltaM).toBeNull();
    expect(projected.spline.every((pt) => pt[1] === 0)).toBe(true);

    // Real SRTM file on disk is preserved
    fs.writeFileSync(
      path.join(circuitsDir, 'spa-francorchamps.json'),
      JSON.stringify({
        circuitId: 'spa-francorchamps',
        coordinates: [
          [-1, 0.2, -1],
          [0, 1.8, 0],
          [1, 0, 1],
        ],
        elevationMinM: 365,
        elevationMaxM: 468,
        elevationDeltaM: 103,
      })
    );
    const preserved = readExistingCircuitElevation(circuitsDir, 'spa-francorchamps');
    expect(preserved).not.toBeNull();
    expect(preserved?.elevationDeltaM).toBe(103);

    // Flat/zeroed file on disk is rejected
    fs.writeFileSync(
      path.join(circuitsDir, 'zeroed-track.json'),
      JSON.stringify({
        circuitId: 'zeroed-track',
        coordinates: [
          [-1, 0, -1],
          [0, 0, 0],
          [1, 0, 1],
        ],
        elevationMinM: 0,
        elevationMaxM: 0,
        elevationDeltaM: 0,
      })
    );
    expect(readExistingCircuitElevation(circuitsDir, 'zeroed-track')).toBeNull();
  });
});
