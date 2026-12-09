# F1 // ARCHIVE — System Architecture Specification

## 1. Executive Summary

F1 // ARCHIVE is a high-performance, offline-capable Formula 1 technical archive, analytics platform, and 3D simulation laboratory spanning 1950 through the 2026 technical regulations.

The platform executes **100% client-side** on static hosting (Cloudflare Pages) with zero backend servers, leveraging browser-native technologies:
- **SQLite-WASM in a dedicated Web Worker** for sub-10ms SQL queries across 77 seasons of Grand Prix data.
- **Three.js & React Three Fiber (R3F)** for procedural Frenet-Serret ribbon tracks and 5-era 3D chassis inspection.
- **Dedicated Web Workers** for deterministic Monte Carlo pit-wall strategy simulations.
- **Contextual Experience Modes (`ExperienceModeContext`)** providing beginner insight banners & 25-term glossary tooltips (`Learn`), dense telemetry (`Pro`), and the live SQL Inspector / CodeMirror 6 query drawer (`Shift + D` Dev Mode).

---

## 2. System Architecture & Component Topology

```
+---------------------------------------------------------------------------------------+
|                                    BROWSER CLIENT                                     |
|                                                                                       |
|   +-------------------------------------------------------------------------------+   |
|   |                        Presentation & UI Layer (React 18)                     |   |
|   |  - Tailwind CSS v4 Carbon Engineering Theme (#0B0E14, #11151E, #E10600)       |   |
|   |  - ExperienceModeContext (Insight Banners, Glossary Tooltips, Shift+D Dev)    |   |
|   |  - Lazy </> Inspect Query Drawer (CodeMirror 6, Isolated Chunk)                |   |
|   +---------------------------------------+---------------------------------------+   |
|                                           |                                           |
|            +------------------------------+-----------------------------+             |
|            |                                                            |             |
|   +--------v----------------------+                            +--------v---------+   |
|   |  Client Data Client & State   |                            |   3D Graphics    |   |
|   |  - archiveDataClient + ?v=    |                            |   & Simulation   |   |
|   |  - TanStack Query v5 + IDB    |                            |  - R3F / Three.js|   |
|   |  - Nuqs URL Search Params     |                            |  - Draco / glTF  |   |
|   +---------------+---------------+                            +--------+---------+   |
|                   |                                                     |             |
|   +---------------v---------------+                            +--------v---------+   |
|   |     Worker Subsystem          |                            |  Procedural Ribs |   |
|   |  - sqliteWorker.ts (SQLite)   |                            |  - Ribbon Builder|   |
|   |  - strategyWorker.ts (MonteC) |                            |  - Frenet Frames |   |
|   +---------------+---------------+                            +------------------+   |
|                   |                                                                   |
+-------------------|-------------------------------------------------------------------+
                    | Lazy Fetch (?v= Cache-Busted via meta.json Handshake)
+-------------------v-------------------------------------------------------------------+
|                        STATIC DEPLOYMENT (CLOUDFLARE PAGES)                           |
|  - /data/f1db-browser.sqlite (indexed SQLite 3 B-Tree, auto-built in prebuild/CI)     |
|  - /data/index/*.json, /data/seasons/*.json, /data/circuits/*.json, /data/telemetry/  |
|  - /models/*.glb (5 eras, Draco compressed, ~1.48 MB total) + /draco/* decoders       |
+---------------------------------------------------------------------------------------+
```

---

## 3. Data Ingestion & ETL Pipeline

Data ingestion and freshness are handled by Node/TypeScript + Python pipelines (`scripts/etl/`):
1. **Auto-Freshness Gatekeeper (`scripts/etl/check-and-sync.ts`)**:
   - `predev`: Checks GitHub latest F1DB release tag against `public/data/index/meta.json` with a 6-hour local cooldown and graceful offline skip.
   - `prebuild`: Ensures `public/data/f1db-browser.sqlite` exists and syncs if stale or missing (`SKIP_DATA_SYNC=1` opt-out supported).
2. **F1DB Ingestion & Validation (`scripts/etl/extract.ts`, `transform.ts`, `validate.ts`, `write.ts`)**:
   - Downloads F1DB release artifacts (with `GITHUB_TOKEN` auth support and release-tag-aware cache invalidation).
   - Enforces path-traversal prevention (Zip-Slip guards).
   - Validates transformed JSON contracts and domain invariants via strict Zod v4 schemas.
   - Emits minified JSON datasets exclusively to `public/data/` (lazy-loaded at runtime via `archiveDataClient.ts`).
3. **Browser SQLite Builder (`scripts/etl/build-browser-sqlite.ts`, `build_browser_sqlite.py`)**:
   - Compiles normalized SQLite B-Trees atomically (`.tmp` + `os.replace`) with primary-key and covering indexes (`driver(id)`, `constructor(id)`, `circuit(id)`, `race(id)`, `country(id)`, `idx_rr_race_driver`, `idx_race_year`, `idx_sds_year_pos`, etc.) and enforces `PRAGMA integrity_check` + `< 15 MB` budget.
4. **Circuit Elevation & Telemetry Calibration**:
   - Matches circuit coordinates against Open-Meteo SRTM elevation grids (`scripts/etl/elevation.ts`).
   - Validates telemetry pack invariants (`scripts/telemetry/__tests__/telemetryPackInvariants.test.ts`).

---

## 4. Client-Side SQL Query Execution Engine

Queries execute 100% in-browser via `sqlClient.ts` and `sqliteWorker.ts`:
- Fetches `/data/f1db-browser.sqlite?v=...` once and initializes an in-memory WebAssembly SQLite instance (`sqlite3_deserialize` with `SQLITE_DESERIALIZE_READONLY`).
- Enforces `PRAGMA query_only = ON;` and restricts statements to read-only `SELECT` / `WITH` queries.
- Enforces a **15,000ms cold-start timeout** and a strict **3,000ms per-query execution timeout cap**, terminating and recreating the worker automatically on runaway queries.
- Includes a `meta.json` boot freshness handshake (`src/lib/archiveFreshness.ts`) that invalidates stale IndexedDB/query caches and resets `sqlClient` whenever a newer F1DB version is deployed.

---

## 5. 3D WebGL & Procedural Pipeline

1. **Procedural Track Ribbon Generator (`circuitRibbonBuilder.ts`)**:
   - Takes GPS latitude, longitude, and elevation points.
   - Projects coordinates into local Cartesian space using Mercator projection.
   - Computes smooth 3D Frenet-Serret frames along the centerline spline to generate road deck, inner/outer kerbs, and apex run-off geometry.
2. **Parametric Blender Python (bpy) 5-Era Vehicle Pipeline (`scripts/blender/build_era_cars.py`, `optimize-car-models.mjs`)**:
   - Standardized coordinate system: `+X` Nose, `-X` Tail, `+Z` Roof (Blender) -> `+Y` Roof, `-Z` Tail, `+X` Nose (glTF 2.0).
   - 5 eras: `1950s_front_engine.glb`, `1988_turbo.glb`, `2004_v10.glb`, `2024_ground_effect.glb`, `2026_active_aero.glb`.
   - 9 canonical material slots mapped dynamically to team liveries via `carMaterialMapper.ts`.
   - Draco geometry compression (`public/draco/*`) keeping the 5-era suite at ~1.48 MB total.

---

## 6. Testing, Verification & Quality Gates

The continuous integration matrix (`.github/workflows/ci.yml`) enforces:
- **Static Typing**: `npx tsc -b` with strict null checks.
- **Linting & Hygiene**: ESLint + Prettier + zero feature `.css` files in `src/features/`.
- **Model Verification**: `npm run models:verify` asserting glTF 2.0 structure, Draco compression, and budgets across all 5 era models.
- **Unit & Integration Coverage**: Vitest v4 with `@vitest/coverage-v8`, enforcing >= 65% thresholds across core modules (`src/api/**`, `src/services/**`, `src/lib/**`, `src/hooks/**`, `src/features/historian/**`, `src/data/dataService.ts`, and math/WebGL modules).
- **Bundle Budget Enforcement**: `npm run size` (`size-limit` enforcing <= 1.5 MB brotlied JS and <= 120 kB brotlied CSS).
- **End-to-End Testing**: Playwright E2E test suite covering navigation, archive views, SQLite Historian, telemetry replay, and 3D interactions.
- **Performance & Accessibility Audits**: Lighthouse CI asserting Accessibility >= 0.90, Best Practices >= 0.90, SEO >= 0.90, and Performance >= 0.80.
