/**
 * F1 // ARCHIVE — Pure-Node ETL Extraction Module
 * Handles safe download, GitHub API authentication, tag-aware cache invalidation,
 * and pure-Node zip extraction using adm-zip.
 */

import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';

export interface ExtractionResult {
  f1dbDir: string;
  geoJsonPath: string;
  sqlitePath: string;
  releaseTag: string;
}

export interface ExtractOptions {
  forceRefresh?: boolean;
  timeoutMs?: number;
  metaPath?: string;
}

const F1DB_REPO = 'f1db/f1db';
const GEOJSON_URL =
  'https://raw.githubusercontent.com/bacinger/f1-circuits/master/f1-circuits.geojson';
const DEFAULT_META_PATH = path.resolve(
  process.cwd(),
  'public',
  'data',
  'index',
  'meta.json'
);
const TAG_STAMP_FILENAME = '.f1db-release-tag';

export function buildGitHubHeaders(url: string): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': 'F1-Archive-ETL/2.0',
  };

  try {
    const parsed = new URL(url);
    const token = process.env.GITHUB_TOKEN?.trim();
    if (token && parsed.hostname === 'api.github.com') {
      headers.Authorization = `Bearer ${token}`;
      headers.Accept = 'application/vnd.github+json';
    }
  } catch {
    // Ignore malformed URL and return default User-Agent
  }

  return headers;
}

export function readLocalMetaVersion(metaPath: string = DEFAULT_META_PATH): string | null {
  try {
    if (!fs.existsSync(metaPath)) return null;
    const raw = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as {
      f1dbVersion?: unknown;
    };
    return typeof raw.f1dbVersion === 'string' && raw.f1dbVersion.trim()
      ? raw.f1dbVersion.trim().replace(/^v/, '')
      : null;
  } catch {
    return null;
  }
}

/**
 * Validates zip entries against Zip-Slip path traversal vulnerability.
 */
export function validateAndExtractZip(zipPath: string, destinationDir: string): void {
  fs.mkdirSync(destinationDir, { recursive: true });
  const zip = new AdmZip(zipPath);
  const zipEntries = zip.getEntries();
  const resolvedDest = path.resolve(destinationDir);

  for (const entry of zipEntries) {
    if (entry.isDirectory) continue;
    const targetPath = path.resolve(destinationDir, entry.entryName);
    if (!targetPath.startsWith(resolvedDest) || entry.entryName.includes('..')) {
      throw new Error(
        `[Security] Zip-slip directory traversal attack detected in entry: ${entry.entryName}`
      );
    }
  }

  zip.extractAllTo(destinationDir, true);
}

/**
 * Downloads a file over HTTPS following redirects.
 */
export async function downloadFile(url: string, destPath: string): Promise<void> {
  const response = await fetch(url, {
    headers: buildGitHubHeaders(url),
    redirect: 'follow',
  });

  if (!response.ok) {
    throw new Error(
      `Failed to download ${url}: HTTP ${response.status} ${response.statusText}`
    );
  }

  const arrayBuffer = await response.arrayBuffer();
  fs.writeFileSync(destPath, Buffer.from(arrayBuffer));
}

/**
 * Fetches the latest F1DB release tag from GitHub API, falling back to local meta.json f1dbVersion.
 */
export async function getLatestF1DBTag(options: {
  timeoutMs?: number;
  metaPath?: string;
} = {}): Promise<string | null> {
  const apiUrl = `https://api.github.com/repos/${F1DB_REPO}/releases/latest`;
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 5000;
  const timerId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(apiUrl, {
      headers: buildGitHubHeaders(apiUrl),
      signal: controller.signal,
    });
    if (res.ok) {
      const data = (await res.json()) as { tag_name?: string };
      if (data.tag_name) {
        return data.tag_name.replace(/^v/, '').trim();
      }
    }
  } catch {
    // Fall back to local meta.json version below
  } finally {
    clearTimeout(timerId);
  }

  return readLocalMetaVersion(options.metaPath);
}

function removeIfExists(targetPath: string): void {
  if (!fs.existsSync(targetPath)) return;
  fs.rmSync(targetPath, { recursive: true, force: true });
}

/**
 * Downloads and extracts only `f1db-sqlite.zip` for a resolved release tag into `cacheDir/f1db.sqlite`.
 */
export async function extractF1DBSqliteForTag(
  cacheDir: string,
  releaseTag: string,
  options: { forceRefresh?: boolean; preserveExistingTagStamp?: boolean } = {}
): Promise<string> {
  fs.mkdirSync(cacheDir, { recursive: true });

  const sqlitePath = path.join(cacheDir, 'f1db.sqlite');
  const dbPath = path.join(cacheDir, 'f1db.db');
  const sqliteZipPath = path.join(cacheDir, 'f1db-sqlite.zip');
  const f1dbDir = path.join(cacheDir, 'f1db');
  const jsonZipPath = path.join(cacheDir, 'f1db-json-splitted.zip');
  const tagStampPath = path.join(cacheDir, TAG_STAMP_FILENAME);

  const cachedTag = fs.existsSync(tagStampPath)
    ? fs.readFileSync(tagStampPath, 'utf-8').trim()
    : null;

  if (options.forceRefresh || (cachedTag && cachedTag !== releaseTag)) {
    removeIfExists(sqliteZipPath);
    removeIfExists(dbPath);
    removeIfExists(sqlitePath);
    if (!options.preserveExistingTagStamp) {
      removeIfExists(jsonZipPath);
      removeIfExists(f1dbDir);
      removeIfExists(tagStampPath);
    }
  }

  if (!fs.existsSync(sqlitePath) || cachedTag !== releaseTag) {
    if (!fs.existsSync(sqliteZipPath)) {
      const sqliteUrl = `https://github.com/${F1DB_REPO}/releases/download/v${releaseTag}/f1db-sqlite.zip`;
      console.log(`🌐 Downloading F1DB SQLite artifact v${releaseTag}...`);
      await downloadFile(sqliteUrl, sqliteZipPath);
    }
    console.log('📦 Extracting f1db.sqlite via adm-zip...');
    removeIfExists(dbPath);
    removeIfExists(sqlitePath);
    validateAndExtractZip(sqliteZipPath, cacheDir);
    if (fs.existsSync(dbPath) && !fs.existsSync(sqlitePath)) {
      fs.renameSync(dbPath, sqlitePath);
    }
    if (!fs.existsSync(sqlitePath)) {
      throw new Error(`f1db.sqlite not found after extracting ${sqliteZipPath}`);
    }
  }

  if (!options.preserveExistingTagStamp) {
    fs.writeFileSync(tagStampPath, `${releaseTag}\n`, 'utf-8');
  }

  return sqlitePath;
}

/**
 * Main extraction orchestrator with release-tag-aware cache invalidation.
 */
export async function extractF1Datasets(
  cacheDir: string,
  options: ExtractOptions = {}
): Promise<ExtractionResult> {
  fs.mkdirSync(cacheDir, { recursive: true });

  const f1dbDir = path.join(cacheDir, 'f1db');
  const geoJsonPath = path.join(cacheDir, 'f1-circuits.geojson');
  const sqlitePath = path.join(cacheDir, 'f1db.sqlite');
  const dbPath = path.join(cacheDir, 'f1db.db');
  const jsonZipPath = path.join(cacheDir, 'f1db-json-splitted.zip');
  const sqliteZipPath = path.join(cacheDir, 'f1db-sqlite.zip');
  const tagStampPath = path.join(cacheDir, TAG_STAMP_FILENAME);

  const releaseTag = await getLatestF1DBTag({
    timeoutMs: options.timeoutMs,
    metaPath: options.metaPath,
  });

  if (!releaseTag) {
    throw new Error(
      'Unable to resolve F1DB release tag from GitHub API or local public/data/index/meta.json.'
    );
  }

  const cachedTag = fs.existsSync(tagStampPath)
    ? fs.readFileSync(tagStampPath, 'utf-8').trim()
    : null;

  if (options.forceRefresh || (cachedTag && cachedTag !== releaseTag)) {
    console.log(
      `♻️ Invalidating stale F1DB cache (cached=${cachedTag ?? 'none'} -> target=${releaseTag})...`
    );
    removeIfExists(jsonZipPath);
    removeIfExists(sqliteZipPath);
    removeIfExists(f1dbDir);
    removeIfExists(dbPath);
    removeIfExists(sqlitePath);
    removeIfExists(tagStampPath);
  }

  // 1. Ensure GeoJSON is present
  if (!fs.existsSync(geoJsonPath)) {
    console.log('🌐 Downloading bacinger/f1-circuits GeoJSON...');
    await downloadFile(GEOJSON_URL, geoJsonPath);
  }

  // 2. Ensure F1DB JSON dataset is extracted for releaseTag
  const requiredJsonFiles = ['f1db-races.json', 'f1db-circuits.json', 'f1db-drivers.json'];
  const hasExtractedJson =
    fs.existsSync(f1dbDir) &&
    requiredJsonFiles.every((f) => fs.existsSync(path.join(f1dbDir, f)));

  if (!hasExtractedJson || cachedTag !== releaseTag) {
    if (!fs.existsSync(jsonZipPath)) {
      const jsonUrl = `https://github.com/${F1DB_REPO}/releases/download/v${releaseTag}/f1db-json-splitted.zip`;
      console.log(`🌐 Downloading F1DB JSON release v${releaseTag}...`);
      await downloadFile(jsonUrl, jsonZipPath);
    }
    console.log('📦 Extracting F1DB JSON files via adm-zip...');
    removeIfExists(f1dbDir);
    validateAndExtractZip(jsonZipPath, f1dbDir);
  }

  // 3. Ensure f1db.sqlite is provisioned for releaseTag
  await extractF1DBSqliteForTag(cacheDir, releaseTag, {
    preserveExistingTagStamp: true,
  });

  // Persist release tag stamp only after all extractions succeed
  fs.writeFileSync(tagStampPath, `${releaseTag}\n`, 'utf-8');

  return {
    f1dbDir,
    geoJsonPath,
    sqlitePath,
    releaseTag,
  };
}
