# ADR-0001: SQLite-WASM for Zero-Latency Offline Historian

## Context and Problem Statement
F1 // ARCHIVE requires fast, flexible, and comprehensive analytical querying across 75+ years of historical Formula 1 data (1950–2026). Traditional architectures rely on remote REST or GraphQL APIs connecting to a backend SQL database. This introduces server operating costs, cold-start latency, rate limits, and network dependence for users.

## Decision
We adopted official SQLite-WASM (`@sqlite.org/sqlite-wasm`) running exclusively in a dedicated browser Web Worker (`src/features/historian/sqliteWorker.ts`) backed by an immutable, pre-indexed SQLite database (`/data/f1db-browser.sqlite`).

## Technical Implementation
1. **Offline Fetch & Storage**: The pre-indexed database is fetched on first Historian/Schema access with `?v=` cache-busting and loaded into WebAssembly memory via `sqlite3_deserialize`. TanStack Query and IndexedDB (`idb-keyval`) cache lightweight metadata and standings queries.
2. **Worker Isolation**: SQL execution runs off the main thread, preventing UI jank during complex multi-table joins.
3. **Safety Timeout**: The client enforces a strict 3,000ms execution timeout cap (and 15,000ms cold-start cap). If a query runs longer (e.g. Cartesian product), the worker is terminated and cleanly restarted.
4. **Read-Only Enforcements**: The database is deserialized with `SQLITE_DESERIALIZE_READONLY`, `PRAGMA query_only = ON;` is enforced at initialization, and `sqliteWorker.ts` permits only `SELECT` / `WITH` statements.

## Consequences
- **Positive**: Zero backend hosting costs; instant sub-10ms query execution; full offline support once cached; complete SQL power available to users on static CDN hosting (Cloudflare Pages).
- **Negative**: Initial download payload of ~4.7–4.9 MB (compressed over HTTP/brotli); limited to the memory constraints of browser WASM.
