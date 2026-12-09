/**
 * F1 // ARCHIVE — Pre-Dev & Pre-Build F1DB Auto-Freshness Gatekeeper
 *
 * - --mode=dev   : 6-hour local cooldown, ~150 ms GitHub release check against meta.json, graceful offline skip.
 * - --mode=build : Ensures public/data/f1db-browser.sqlite exists and syncs if stale or missing.
 * - Opt-out      : Set SKIP_DATA_SYNC=1 to bypass all freshness checks & downloads.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  buildGitHubHeaders,
  extractF1DBSqliteForTag,
  readLocalMetaVersion,
} from './extract';
import { buildBrowserSqlite } from './build-browser-sqlite';

export type GatekeeperMode = 'dev' | 'build';

export interface CheckAndSyncOptions {
  mode: GatekeeperMode;
  rootDir?: string;
  skipElevationFetch?: boolean;
  skipDataSync?: boolean;
  cooldownMs?: number;
}

export interface CheckAndSyncDeps {
  fetchLatestTag?: () => Promise<string | null>;
  extractSourceSqlite?: (opts: { cacheDir: string; releaseTag: string }) => Promise<void> | void;
  runSyncData?: (opts: { rootDir: string; skipElevationFetch: boolean }) => void;
  runBuildBrowserDb?: () => void;
  now?: () => number;
}

export interface CheckAndSyncResult {
  action: 'skipped' | 'up-to-date' | 'built-db' | 'synced' | 'offline-skip';
  reason: string;
  localVersion: string | null;
  latestTag?: string | null;
}

export const DEFAULT_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 hours
const F1DB_RELEASES_LATEST_URL = 'https://api.github.com/repos/f1db/f1db/releases/latest';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..', '..');

export async function fetchLatestGitHubReleaseTag(timeoutMs = 2500): Promise<string | null> {
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(F1DB_RELEASES_LATEST_URL, {
      headers: buildGitHubHeaders(F1DB_RELEASES_LATEST_URL),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { tag_name?: unknown };
    if (typeof data.tag_name === 'string' && data.tag_name.trim()) {
      return data.tag_name.trim().replace(/^v/, '');
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timerId);
  }
}

function defaultRunSyncData(opts: { rootDir: string; skipElevationFetch: boolean }): void {
  const tsxCli = path.join(opts.rootDir, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const etlEntry = path.join(opts.rootDir, 'scripts', 'etl', 'index.ts');
  const args = [etlEntry];
  if (opts.skipElevationFetch) {
    args.push('--skip-elevation-fetch');
  }

  const useNodeTsx = fs.existsSync(tsxCli);
  const cmd = useNodeTsx ? process.execPath : 'npx';
  const cmdArgs = useNodeTsx ? [tsxCli, ...args] : ['tsx', ...args];

  const result = spawnSync(cmd, cmdArgs, {
    stdio: 'inherit',
    cwd: opts.rootDir,
    shell: !useNodeTsx && process.platform === 'win32',
  });

  if (result.error) {
    throw new Error(`Failed to execute ETL sync: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`ETL sync exited with status ${result.status}`);
  }
}

function writeCooldownStamp(stampPath: string, timestampMs: number): void {
  try {
    fs.mkdirSync(path.dirname(stampPath), { recursive: true });
    fs.writeFileSync(stampPath, `${timestampMs}\n`, 'utf-8');
  } catch {
    // Non-fatal in read-only environments
  }
}

function readCooldownStamp(stampPath: string): number | null {
  try {
    if (!fs.existsSync(stampPath)) return null;
    const parsed = Number(fs.readFileSync(stampPath, 'utf-8').trim());
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function checkAndSync(
  options: CheckAndSyncOptions,
  deps: CheckAndSyncDeps = {}
): Promise<CheckAndSyncResult> {
  const rootDir = options.rootDir ?? DEFAULT_ROOT_DIR;
  const skipDataSync = options.skipDataSync ?? process.env.SKIP_DATA_SYNC === '1';
  const skipElevationFetch =
    options.skipElevationFetch ?? process.env.CI === 'true';
  const cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
  const now = deps.now ?? (() => Date.now());
  const fetchLatestTag = deps.fetchLatestTag ?? (() => fetchLatestGitHubReleaseTag());
  const extractSourceSqlite =
    deps.extractSourceSqlite ??
    (async ({ cacheDir: dir, releaseTag }) => {
      await extractF1DBSqliteForTag(dir, releaseTag);
    });
  const runSyncData = deps.runSyncData ?? defaultRunSyncData;
  const runBuildBrowserDb = deps.runBuildBrowserDb ?? buildBrowserSqlite;

  const metaPath = path.join(rootDir, 'public', 'data', 'index', 'meta.json');
  const browserDbPath = path.join(rootDir, 'public', 'data', 'f1db-browser.sqlite');
  const cacheDir = path.join(rootDir, 'scripts', '.cache');
  const sourceSqlitePath = path.join(cacheDir, 'f1db.sqlite');
  const tagStampPath = path.join(cacheDir, '.f1db-release-tag');
  const cooldownStampPath = path.join(cacheDir, '.last-freshness-check');

  const localVersion = readLocalMetaVersion(metaPath);

  if (skipDataSync) {
    console.log('[check-and-sync] SKIP_DATA_SYNC=1 set; bypassing F1DB freshness check.');
    return { action: 'skipped', reason: 'SKIP_DATA_SYNC', localVersion };
  }

  const hasBrowserDb = fs.existsSync(browserDbPath);
  const hasSourceSqlite = fs.existsSync(sourceSqlitePath);
  const cachedTag = fs.existsSync(tagStampPath)
    ? fs.readFileSync(tagStampPath, 'utf-8').trim()
    : null;

  // In dev mode, honor the 6h cooldown when local DB + meta already exist
  if (options.mode === 'dev' && hasBrowserDb && localVersion) {
    const lastCheckMs = readCooldownStamp(cooldownStampPath);
    if (lastCheckMs !== null && now() - lastCheckMs < cooldownMs) {
      return { action: 'up-to-date', reason: 'cooldown', localVersion };
    }
  }

  const latestTag = await fetchLatestTag();

  if (latestTag === null) {
    if (hasBrowserDb && localVersion) {
      console.warn(
        `[check-and-sync] GitHub release check unavailable; using local F1DB v${localVersion}.`
      );
      return {
        action: 'offline-skip',
        reason: 'network-unavailable',
        localVersion,
        latestTag: null,
      };
    }

    if (!hasBrowserDb && hasSourceSqlite && localVersion) {
      console.log(
        `[check-and-sync] Offline with cached f1db.sqlite; rebuilding public/data/f1db-browser.sqlite...`
      );
      runBuildBrowserDb();
      return {
        action: 'built-db',
        reason: 'offline-local-db',
        localVersion,
        latestTag: null,
      };
    }

    if (options.mode === 'dev') {
      console.warn(
        '[check-and-sync] Offline and public/data/f1db-browser.sqlite is missing; Historian SQL queries will be unavailable until synced.'
      );
      return {
        action: 'offline-skip',
        reason: 'missing-db-offline',
        localVersion,
        latestTag: null,
      };
    }

    throw new Error(
      '[check-and-sync] Cannot build production bundle: public/data/f1db-browser.sqlite is missing and GitHub release check failed.'
    );
  }

  const isStale = !localVersion || localVersion !== latestTag;

  if (!isStale) {
    if (hasBrowserDb) {
      if (options.mode === 'dev') {
        writeCooldownStamp(cooldownStampPath, now());
      }
      console.log(`[check-and-sync] F1DB dataset is up to date (v${localVersion}).`);
      return { action: 'up-to-date', reason: 'tag-match', localVersion, latestTag };
    }

    if (hasSourceSqlite && (!cachedTag || cachedTag === localVersion)) {
      console.log(
        `[check-and-sync] Data JSONs at v${localVersion}, building missing public/data/f1db-browser.sqlite...`
      );
      runBuildBrowserDb();
      writeCooldownStamp(cooldownStampPath, now());
      return { action: 'built-db', reason: 'missing-browser-db', localVersion, latestTag };
    }

    // Committed JSONs already match latestTag; only f1db-browser.sqlite (+ possibly source cache) is missing.
    // Download only f1db-sqlite.zip and build f1db-browser.sqlite without regenerating public/data/**/*.json.
    console.log(
      `[check-and-sync] Data JSONs at v${localVersion} match latest; provisioning f1db.sqlite and building public/data/f1db-browser.sqlite...`
    );
    await extractSourceSqlite({ cacheDir, releaseTag: latestTag });
    runBuildBrowserDb();
    writeCooldownStamp(cooldownStampPath, now());
    return {
      action: 'built-db',
      reason: 'missing-browser-db-sqlite-only',
      localVersion,
      latestTag,
    };
  }

  console.log(
    `[check-and-sync] New F1DB release detected (${localVersion ?? 'none'} -> ${latestTag}); syncing...`
  );
  runSyncData({ rootDir, skipElevationFetch });
  writeCooldownStamp(cooldownStampPath, now());
  return { action: 'synced', reason: 'stale-version', localVersion, latestTag };
}

export function parseCliArgs(argv: string[]): CheckAndSyncOptions {
  let mode: GatekeeperMode = 'dev';
  let skipElevationFetch: boolean | undefined;

  for (const arg of argv) {
    if (arg.startsWith('--mode=')) {
      const val = arg.slice('--mode='.length);
      if (val === 'dev' || val === 'build') {
        mode = val;
      } else {
        throw new Error(`Invalid --mode value "${val}". Expected "dev" or "build".`);
      }
    } else if (arg === '--skip-elevation-fetch') {
      skipElevationFetch = true;
    }
  }

  return { mode, skipElevationFetch };
}

const isCliEntrypoint =
  Boolean(process.argv[1]) &&
  (process.platform === 'win32'
    ? path.resolve(process.argv[1]).toLowerCase() === path.resolve(__filename).toLowerCase()
    : path.resolve(process.argv[1]) === path.resolve(__filename));

if (isCliEntrypoint) {
  const opts = parseCliArgs(process.argv.slice(2));
  checkAndSync(opts)
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[check-and-sync] Fatal error:', err);
      process.exit(1);
    });
}
