<p align="center">
  <img src="public/favicon.svg" width="72" alt="F1 Archive Logo" />
</p>

<h1 align="center">F1 // ARCHIVE — The Evolution of Speed</h1>

<p align="center">
  <strong>Cinematic Formula 1 Historical Archive, 3D Telemetry Replay, Parametric Vehicle Lab &amp; Offline SQL Historian</strong><br/>
  Spanning 77 seasons (1950–2026), 921 drivers, 76 constructors, 78 circuits, and interactive 3D WebGL engineering simulations — running 100% client-side on Cloudflare Pages.
</p>

<p align="center">
  <strong>Live Deployment: <a href="https://f1-archive.pages.dev/">https://f1-archive.pages.dev/</a></strong>
</p>

<p align="center">
  <a href="https://f1-archive.pages.dev/"><img src="https://img.shields.io/badge/Cloudflare_Pages-Live_Demo-F38020?style=flat-square&logo=cloudflarepages&logoColor=white" alt="Live Demo on Cloudflare Pages" /></a>
  <img src="https://img.shields.io/badge/React-18.3.1-61DAFB?style=flat-square&logo=react&logoColor=white" alt="React 18" />
  <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5.8" />
  <img src="https://img.shields.io/badge/Three.js-R174-000000?style=flat-square&logo=threedotjs&logoColor=white" alt="Three.js R174" />
  <img src="https://img.shields.io/badge/Vite-6.x-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite 6" />
  <img src="https://img.shields.io/badge/SQLite_WASM-3.54-003B57?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite WASM" />
  <img src="https://img.shields.io/badge/Vitest-466+_Passed-00E701?style=flat-square&logo=vitest&logoColor=white" alt="Unit Tests" />
  <img src="https://img.shields.io/badge/Playwright-E2E-45ba4b?style=flat-square&logo=playwright&logoColor=white" alt="Playwright E2E" />
  <img src="https://img.shields.io/badge/5--Era_GLB_Suite-1.48_MB_Draco-00D2FF?style=flat-square" alt="5-Era GLB Suite" />
</p>

---

## ⚡ Architecture & Highlights

- **100% Browser-Native SQLite Engine (`@sqlite.org/sqlite-wasm`)**: Queries a pre-indexed SQLite 3 database (`public/data/f1db-browser.sqlite`, ~4.7 MB) directly inside an off-thread Web Worker (`PRAGMA query_only = ON`, 3,000ms execution cap). Zero backend servers required.
- **Lazy Runtime Data & Boot Freshness Handshake**: Historical index datasets load on demand from `/data/index/*.json` via `archiveDataClient.ts` + TanStack Query, with a boot-time `meta.json` (`cache: 'no-store'`) handshake that automatically invalidates stale IndexedDB/query caches and appends `?v=` cache-busters on new deployments.
- **Parametric 5-Era 3D Vehicle Lab**: 5 distinct historical chassis (`1950s Front-Engine`, `1988 Turbo Cockpit-Forward`, `2004 V10 High-Downforce`, `2024 Ground-Effect`, and `2026 Active Aero`) compressed with Draco (~1.48 MB across all 5 GLBs), dynamic team liveries, and interactive anatomy hotspots.
- **Topographic 3D Circuit Ribbons & 2D SVG Maps**: Procedural 3D track extrusion using Frenet-Serret spatial frames, Open-Meteo SRTM satellite elevation deltas, zebra kerbs, and animated sector lighting across 78 circuits with a 2D SVG toggle.
- **High-Performance Telemetry & 3D Ghost-Lap Replay**: Micro-sector anchored dual-car playback, 4-channel synchronized uPlot graphs (speed, throttle, brake, gear/RPM), time delta traces ($\Delta t$), and OpenF1 live session ingestion with LRU caching.
- **Monte Carlo Pit-Wall Strategy Simulator**: Deterministic Mulberry32 PRNG engine running 1,000–5,000 race simulations in an off-thread Web Worker, modeling compound degradation cliffs, fuel burn pace progression ($-0.035\text{ s/lap}$), and pit loss windows.
- **Contextual Experience Modes (`ExperienceModeContext`)**: Guided insight banners & 25-term F1 glossary tooltips (`Learn`), full analytical telemetry (`Pro`), and a live SQL Inspector / CodeMirror 6 query drawer (`Shift + D` Dev Mode).
- **Zero-Waste WebGL & Offline PWA**: Three.js `frameloop="demand"`, shared canvas architecture across sub-routes, Workbox PWA runtime caching (`dist/sw.js`), strict CSP & Cloudflare Pages `public/_headers`, and bundle size enforcement ($< 1.5\text{ MB}$ JS brotlied, $< 120\text{ kB}$ CSS brotlied).

---

## 🏗️ System Architecture

```mermaid
flowchart TD
    subgraph DataPipeline[Data Pipeline & Auto-Freshness ETL]
        F1DB[(F1DB CC-BY-4.0)] --> Gatekeeper[predev / prebuild check-and-sync.ts]
        GeoJSON[(bacinger GeoJSON)] --> SyncScript[npm run sync:data]
        OpenMeteo[(Open-Meteo SRTM)] --> SyncScript
        Gatekeeper --> SyncScript
        SyncScript --> StaticBundles[public/data/index/ & seasons/ & circuits/]
        SyncScript --> DBBuilder[npm run build:browser-db]
        DBBuilder --> BrowserDB[(public/data/f1db-browser.sqlite ~4.7MB)]
    end

    subgraph ClientCore[Static Client Application (Cloudflare Pages)]
        AppRoot[App Shell & Boot Freshness Handshake] --> Nav[Navigation & Search Palette]
        AppRoot --> QueryProvider[TanStack Query v5 + IndexedDB Persister]
        AppRoot --> InspectDrawer[Lazy Inspect Query Drawer]

        Nav --> Home[Home Hub & Starter Stories]
        Nav --> ArchiveHub[Archive Hub: Seasons, Drivers, Constructors]
        Nav --> Circuits[Circuits: 2D SVG / 3D Topographic Ribbons]
        Nav --> Telemetry[Telemetry: Ghost Lap & uPlot Traces]
        Nav --> Strategy[Strategy: Monte Carlo Pit-Wall Simulator]
        Nav --> CADLab[Vehicle Lab: 5-Era 3D Models & Hotspots]
        Nav --> Historian[SQL Historian: Text-to-SQL & CodeMirror 6]
        Nav --> Docs[System Architecture Explorer & ADRs]

        Circuits --> RibbonEngine[circuitRibbonBuilder & Frenet-Serret Frame]
        Telemetry --> TelemetryMath[Normalized Distance Interp & uPlot]
        Strategy --> StrategyWorker[Mulberry32 Web Worker Engine]
        CADLab --> ThreeCanvas[Three.js r174 / R3F + Draco]
        Historian --> SQLiteWorker[@sqlite.org/sqlite-wasm Web Worker]
    end
```

---

## 📦 Feature Breakdown by Hub

### 1. 🏠 Home Hub & Contextual Depth
- **Starter Stories & On This Day**: Curated historical entry points and daily race/birthday milestones backed by `/data/historical-events.json`.
- **Paddock Favorites**: Pin drivers and constructors to local storage with canonical ID normalization.
- **Dev Mode & Inspect Query Drawer (`Shift + D` / `</>`)**: Global CodeMirror 6 drawer inspecting the live SQL or REST query powering the active view.
- **Keyboard Shortcuts**: Global hotkeys `1`–`5` for hub switching, `Cmd/Ctrl + K` for command search, `Shift + P` for performance HUD, `Shift + D` for Dev Mode, and `?` for the shortcut cheat sheet.

### 2. 📚 Archive Hub: Seasons, Drivers & Constructors
- **Virtualized Driver Directory**: Smooth 60 FPS scrolling through 921 historical drivers using `@tanstack/react-virtual` and portrait resolution via Wikimedia Commons / SVG helmet fallbacks.
- **Era-Normalized Head-to-Head**: Direct teammate comparison engine filtering non-mutual races, DNS entries, and mid-season team transfers.
- **Cross-Era What-If Championship Simulator**: Recalculates any World Championship (1950–2026) under alternative scoring systems (including best-N dropped scores).
- **URL State Synchronization**: Deep-linkable search, filters, and active comparison tabs via `nuqs`.

### 3. 🗺️ Circuits Hub: 2D Maps & 3D Topographic Ribbons
- **Dual Representation**: Instant toggle between 2D SVG vector maps and 3D WebGL extruded topographic ribbons across 78 circuits.
- **Real-World SRTM Elevation**: Extrudes asphalt ribbons using Open-Meteo satellite elevation profiles (e.g. Spa-Francorchamps' 103 m elevation delta).
- **Corner DNA Telemetry**: Interactive corner analysis with apex gear, entry speeds, corner radius, braking G-forces, and famous overtake zones.

### 4. ⏱️ Telemetry & Monte Carlo Strategy Simulator
- **Dual-Car 3D Ghost Lap**: Real-time dual-car replay synchronized along normalized track distance ($s \in [0, 1]$).
- **Synchronized 4-Channel uPlot Traces**: Speed, Throttle, Brake, and Gear/RPM aligned with the 3D replay car position, plus OpenF1 live session ingestion.
- **Deterministic Monte Carlo Web Worker**: Simulates 1,000 to 5,000 race iterations using Mulberry32 PRNG.

### 5. 🏎️ 3D Vehicle Evolution Lab
- **5-Era Architectural Progression**: `1950s Front-Engine`, `1988 Turbo`, `2004 V10`, `2024 Ground Effect`, and `2026 Active Aero`.
- **Draco-Compressed glTF Pipeline**: 5 GLB assets totaling ~1.48 MB with dynamic team liveries, PBR carbon weave shaders, and interactive anatomy hotspots.

### 6. 🏛️ Offline SQL Historian (`/historian`)
- **Browser-Native SQLite 3**: Embedded `@sqlite.org/sqlite-wasm` running inside an off-thread Web Worker over a pre-indexed SQLite database.
- **CodeMirror 6 Editor & Natural-Language Parser**: Syntax-highlighted SQL workspace, 16 analytical presets, natural-language text-to-SQL, and one-click CSV/JSON export.

### 7. 📖 In-App Architecture Explorer (`/docs`)
- **System Blueprint, Live Schema Inspector & ADRs**: Interactive topology overview, live `sqlite_master` introspection, and in-app ADR reader (`0001`–`0005`).

---

## 🛠️ Tech Stack & Dependencies

| Category | Technologies | Description |
|---|---|---|
| **Core Framework** | React 18.3, TypeScript 5.8, Vite 6.x | Strict mode, modular ESM architecture |
| **3D & WebGL Engine** | Three.js r174, `@react-three/fiber` 8.18, `@react-three/drei` 9.122 | Canvas pooling, demand frameloop, Draco decoding |
| **Database & Engine** | `@sqlite.org/sqlite-wasm` 3.54, Web Workers | Offline SQLite 3 B-Tree engine in browser worker |
| **Data Viz & Telemetry** | `uplot` 1.6, `echarts` 6.1 | 60 FPS multi-channel synchronized traces |
| **Code Editor** | `codemirror` 6, `@codemirror/lang-sql` | SQL syntax highlighting, line numbers, dark theme |
| **State & Networking** | `@tanstack/react-query` 5.108, `idb-keyval` 6.3, `nuqs` 2.10 | IndexedDB persistence, URL query param syncing |
| **Styling & Motion** | Tailwind CSS v4, Radix UI Primitives, Lucide Icons, Motion | Responsive dark-mode carbon telemetry UI |
| **Validation & Schema** | `zod` 4.6 | Strict runtime data contracts across ETL and live APIs |
| **Testing & Hosting** | Vitest 4.1, Playwright 1.65, Cloudflare Pages | Unit/coverage gates, E2E suite, `_headers` CSP/caching |

---

## 🚀 Getting Started

### Prerequisites
- **Node.js**: $\ge 20.19.0$
- **npm**: $\ge 10.0.0$
- **Python**: $\ge 3.10$ (standard library `sqlite3` used by `build_browser_sqlite.py`)

### 1. Clone & Install Dependencies
```bash
git clone https://github.com/Khare69/F1-Archive.git
cd F1-Archive
npm install
```

### 2. Run Development Server
`npm run dev` automatically runs `predev` (`scripts/etl/check-and-sync.ts --mode=dev`), which performs a fast 6-hour-cooldown check against the latest F1DB release and rebuilds `public/data/f1db-browser.sqlite` if needed (skipping gracefully offline):
```bash
npm run dev
```
Open [http://localhost:5173](http://localhost:5173) in your browser.

### 3. Manual Data & Database Sync (Optional)
```bash
# Ingest raw historical datasets and rebuild browser SQLite DB
npm run sync:data

# Rebuild only public/data/f1db-browser.sqlite from scripts/.cache/f1db.sqlite
npm run build:browser-db
```

### 4. Cloudflare Pages Deployment
The production site is hosted at [https://f1-archive.pages.dev/](https://f1-archive.pages.dev/):
- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **Security & Caching headers:** Configured via [`public/_headers`](public/_headers)
- **Automated post-race rebuilds:** Weekly F1DB syncs trigger a Cloudflare Pages rebuild via `CF_PAGES_DEPLOY_HOOK` in [`.github/workflows/sync-f1db.yml`](.github/workflows/sync-f1db.yml)

---

## 📜 Available Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Runs `predev` freshness check, then starts Vite dev server (`localhost:5173`) |
| `npm run build` | Runs `prebuild` DB/freshness check (`SKIP_DATA_SYNC=1` to bypass), compiles TypeScript, and builds `dist/` |
| `npm run preview` | Locally serves the production build in `dist/` |
| `npm run lint` | Runs ESLint checks across `src/` |
| `npm run format` | Formats source code with Prettier |
| `npm test` | Runs the full Vitest unit test suite |
| `npm run test:watch` | Starts Vitest in interactive watch mode |
| `npm run test:coverage` | Computes test coverage with v8 engine (enforces $\ge 65\%$ thresholds) |
| `npm run test:e2e` | Executes Playwright end-to-end tests across all views |
| `npm run models:optimize` | Runs Draco glTF compressor on raw vehicle meshes |
| `npm run models:verify` | Validates geometry, polycount, bounding boxes, and Draco chunks on all 5 era models |
| `npm run sync:data` | Executes the upstream F1DB extraction, Zod validation, and SQLite build pipeline |
| `npm run sync:portraits` | Refreshes curated Wikimedia driver portrait index (`public/data/index/driver-portraits.json`) |
| `npm run build:browser-db` | Assembles the pre-indexed SQLite browser database (`public/data/f1db-browser.sqlite`) |
| `npm run size` | Enforces bundle budgets ($\le 1.5\text{ MB}$ JS brotlied, $\le 120\text{ kB}$ CSS brotlied) |
| `npm run audit:lighthouse` | Audits accessibility, SEO, and best practices with Lighthouse CI |

---

## 📂 Project Structure

```
F1-Archive/
├── .github/workflows/       # CI & weekly post-race F1DB sync workflows
├── docs/adr/                # Architectural Decision Records (0001–0005)
├── e2e/                     # Playwright end-to-end tests (app.spec.ts)
├── public/                  # Static assets served directly & copied to dist/
│   ├── _headers             # Cloudflare Pages CSP & Cache-Control rules
│   ├── data/                # Tracked F1DB JSON feeds, splines, telemetry & gitignored *.sqlite
│   ├── draco/               # Draco WASM/JS mesh decoders
│   └── models/              # Draco-compressed 5-era glTF chassis models (~1.48 MB total)
├── scripts/                 # Automation, ETL, and verification tooling
│   ├── blender/             # Parametric Blender Python (bpy) vehicle scripts, optimizer & validator
│   ├── etl/                 # F1DB extraction, freshness gatekeeper, Zod validation & SQLite builder
│   └── telemetry/           # Telemetry pack generation & invariant testing
├── src/                     # React application source code
│   ├── api/                 # Jolpica & OpenF1 REST clients with Zod schemas and httpClient
│   ├── components/          # Reusable UI primitives, Navigation, DevTools & HUD
│   ├── contexts/            # React context providers (ExperienceMode, InspectQuery, UserPreferences)
│   ├── data/                # Hydrated archive dataService, glossary, hotspots & corner registries
│   ├── features/            # Feature modules partitioned by domain
│   │   ├── cars/            # 3D Vehicle Lab, era registry, liveries & anatomy
│   │   ├── circuits/        # Topographic 3D ribbons, 2D SVG maps & Corner DNA
│   │   ├── docs/            # Architecture Explorer & in-app ADR reader
│   │   ├── drivers/         # Driver archive, virtual list & H2H comparison
│   │   ├── historian/       # SQLite-WASM worker, presets, NL parser & CodeMirror editor
│   │   ├── home/            # Home view, starter stories, Favorites & OnThisDay
│   │   ├── seasons/         # Seasons archive & What-If scoring simulator
│   │   ├── strategy/        # Monte Carlo pit-wall simulator & Web Worker
│   │   └── telemetry/       # 3D ghost lap replay, uPlot graphs & OpenF1 loader
│   ├── hooks/               # Custom hooks (useArchiveData, shortcuts, disposal, meta)
│   ├── lib/                 # IndexedDB persisters, queryClient & boot freshness handshake
│   ├── routes/              # React Router definitions & route shells
│   ├── services/            # Lazy archiveDataClient & driverPortraitClient
│   └── types/               # TypeScript interfaces & domain types
├── package.json             # Pinned dependencies, predev/prebuild hooks & npm scripts
├── tsconfig.json            # Strict TypeScript configuration
└── vite.config.ts           # Vite build, Workbox PWA runtime caching & Vitest coverage config
```

---

## 🧪 Testing & Verification Matrix

```bash
# 1. Clean code lint check
npm run lint

# 2. Strict TypeScript type compilation
npx tsc -b

# 3. 3D Era Vehicle Mesh Validation
npm run models:verify

# 4. Unit Test Suite & Code Coverage
npm run test:coverage

# 5. Production Bundle Build & Size Budget Enforcement
npm run build && npm run size

# 6. Playwright End-to-End Suite
npm run test:e2e

# 7. Lighthouse CI Performance & Accessibility Audit
npm run audit:lighthouse
```

---

## 🏛️ Architecture & Decision Records

Technical decisions are documented as Architectural Decision Records under `docs/adr/` and viewable directly within the application at `/docs`:

- [ADR-0001: SQLite-WASM for Zero-Latency Offline Historian](docs/adr/0001-sqlite-wasm-offline-historian.md)
- [ADR-0002: Procedural Dual-Mesh Ribbon Generator for 3D Tracks](docs/adr/0002-procedural-dual-mesh-ribbon-circuits.md)
- [ADR-0003: Head-to-Head Era Normalization Engine](docs/adr/0003-head-to-head-era-normalization.md)
- [ADR-0004: Pure-Math Deterministic Mulberry32 Strategy Worker](docs/adr/0004-pure-math-deterministic-mulberry32-strategy-worker.md)
- [ADR-0005: Blender Procedural 5-Era Car Pipeline](docs/adr/0005-blender-and-procedural-circuits.md)

Detailed system architecture and data pipelines are elaborated in [ARCHITECTURE.md](ARCHITECTURE.md).

---

## ⚖️ Data Sources, Licensing & Attributions

- **Formula 1 Disclaimer**: This project is unofficial and is not associated in any way with the Formula 1 companies. F1, FORMULA ONE, FORMULA 1, FIA FORMULA ONE WORLD CHAMPIONSHIP, GRAND PRIX, and related marks are trademarks of Formula One Licensing B.V.
- **F1DB**: Historical race results, drivers, constructors, and championship standings are sourced from [F1DB](https://github.com/f1db/f1db) under the [Creative Commons Attribution 4.0 International (CC-BY-4.0)](https://creativecommons.org/licenses/by/4.0/) license.
- **Circuit GeoJSON**: Geographic circuit outlines are adapted from [bacinger/f1-circuits](https://github.com/bacinger/f1-circuits) under the [MIT License](https://opensource.org/licenses/MIT).
- **SRTM Topography**: Elevation data provided by the [Open-Meteo Elevation API](https://open-meteo.com/en/docs/elevation-api) under the [CC-BY-4.0 License](https://creativecommons.org/licenses/by/4.0/).
- **Live Standings**: Live championship tables are queried via the [Jolpica F1 API](https://github.com/jolpica/jolpica-f1).
- **Telemetry Feeds**: High-resolution telemetry traces are ingested via the [OpenF1 API](https://openf1.org) under the [Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0)](https://creativecommons.org/licenses/by-nc-sa/4.0/) license.
- **3D Vehicle Chassis Models (CC-BY-4.0)**:
  - **1950s Front-Engine**: ["Mercedes-Benz W196"](https://skfb.ly/p9B9P) by The_Nuke_Remolacha ([CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/))
  - **1988 Turbo**: ["McLaren MP4/4"](https://skfb.ly/pMXw8) by Yuvan Shankar ([CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/))
  - **2004 V10**: ["2004 Ferrari F2004"](https://skfb.ly/pOKtA) by Dave Love SketchFab ([CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/))
  - **2024 Ground Effect**: ["2024 Redbull RB20"](https://skfb.ly/pKW6t) by Dave Love SketchFab ([CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/))
  - **2026 Active Aero**: ["2026 Ferrari SF-26"](https://skfb.ly/pOxLv) by Dave Love SketchFab ([CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/))
- **Driver Portraits**: Historical &amp; active driver portraits indexed from [Wikimedia Commons](https://commons.wikimedia.org/) via the [Wikipedia REST API](https://en.wikipedia.org/api/rest_v1/) under CC-BY-SA / public domain licenses, with offline SVG helmet fallbacks.
- **Source Code**: The application code is open-source under the [MIT License](LICENSES.md).
