/**
 * F1 // ARCHIVE — SQLite Client Interface
 * Coordinates Web Worker execution (SQLite-WASM) with separate cold-start
 * initialization timeout (15s) and per-query execution cap (3s).
 */

import type { EntityIndex, HistorianQueryResult } from './types';
import type { WorkerInMessage, WorkerOutMessage } from './sqliteWorker';
import { DEFAULT_ENTITY_INDEX } from './nlParser';
import { resolveDataUrl } from '../../services/archiveDataClient';

const COLD_START_TIMEOUT_MS = 15000;
const QUERY_TIMEOUT_MS = 3000;

function normalizeEntityKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function mergeAliasList<T extends { id: string; name: string; aliases?: string[] }>(
  workerList: T[],
  curatedList: T[]
): T[] {
  const curatedById = new Map<string, T>();
  const curatedByName = new Map<string, T>();

  for (const item of curatedList) {
    curatedById.set(item.id.toLowerCase(), item);
    curatedByName.set(normalizeEntityKey(item.name), item);
    for (const alias of item.aliases || []) {
      curatedByName.set(normalizeEntityKey(alias), item);
    }
  }

  return workerList.map((entity) => {
    const match =
      curatedById.get(entity.id.toLowerCase()) ||
      curatedByName.get(normalizeEntityKey(entity.name)) ||
      curatedByName.get(normalizeEntityKey(entity.id));
    if (!match) return entity;

    const merged = Array.from(
      new Set([...(entity.aliases || []), ...(match.aliases || []), entity.id])
    );
    return { ...entity, aliases: merged };
  });
}

export function mergeCuratedEntityAliases(workerEntities: EntityIndex): EntityIndex {
  return {
    drivers: mergeAliasList(workerEntities.drivers, DEFAULT_ENTITY_INDEX.drivers),
    constructors: mergeAliasList(workerEntities.constructors, DEFAULT_ENTITY_INDEX.constructors),
    circuits: mergeAliasList(workerEntities.circuits, DEFAULT_ENTITY_INDEX.circuits),
  };
}

interface NodeSqliteBridge {
  init: () => Promise<void>;
  execute: (
    sql: string,
    params: (string | number)[],
    maxRows: number,
    naturalPrompt?: string
  ) => Promise<HistorianQueryResult>;
}

export interface SqlQueryOptions {
  maxRows?: number;
  naturalPrompt?: string;
}

class SqlClient {
  private worker: Worker | null = null;
  private readyPromise: Promise<void> | null = null;
  private resolveReady: (() => void) | null = null;
  private rejectReady: ((err: Error) => void) | null = null;
  private readyTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private isReady = false;
  private pendingRequests = new Map<
    string,
    {
      resolve: (value: WorkerOutMessage) => void;
      reject: (reason: Error) => void;
      timeoutId: ReturnType<typeof setTimeout>;
    }
  >();
  private requestCounter = 0;
  private cachedEntities: EntityIndex | null = null;

  private isNodeEnv(): boolean {
    return typeof Worker === 'undefined';
  }

  private getNodeBridge(): NodeSqliteBridge {
    const bridge = (globalThis as { __f1ArchiveSqliteBridge?: NodeSqliteBridge }).__f1ArchiveSqliteBridge;
    if (!bridge) {
      throw new Error('Node SQLite test bridge is not initialized.');
    }
    return bridge;
  }

  private async initNodeEnvironment(): Promise<void> {
    await this.getNodeBridge().init();
  }

  private getWorker(): Worker {
    if (!this.worker) {
      this.isReady = false;
      this.worker = new Worker(new URL('./sqliteWorker.ts', import.meta.url), {
        type: 'module'
      });

      this.readyPromise = new Promise<void>((resolve, reject) => {
        this.resolveReady = resolve;
        this.rejectReady = reject;
        this.readyTimeoutId = setTimeout(() => {
          const timeoutErr = new Error(
            `SQLite-WASM cold-start initialization timed out (exceeded ${COLD_START_TIMEOUT_MS / 1000}s).`
          );
          this.terminateWorker(timeoutErr.message);
        }, COLD_START_TIMEOUT_MS);
      });

      this.worker.onmessage = (event: MessageEvent<WorkerOutMessage>) => {
        const msg = event.data;

        if (msg.type === 'READY') {
          if (this.readyTimeoutId) {
            clearTimeout(this.readyTimeoutId);
            this.readyTimeoutId = null;
          }
          this.isReady = true;
          this.resolveReady?.();
          this.resolveReady = null;
          this.rejectReady = null;
          return;
        }

        if (msg.type === 'ERROR' && (msg.requestId === 'init' || !this.isReady)) {
          const initError = new Error(msg.error || 'SQLite-WASM worker initialization failed.');
          if ('requestId' in msg && msg.requestId) {
            const pending = this.pendingRequests.get(msg.requestId);
            if (pending) {
              clearTimeout(pending.timeoutId);
              this.pendingRequests.delete(msg.requestId);
              pending.reject(initError);
            }
          }
          this.terminateWorker(initError.message);
          return;
        }

        if ('requestId' in msg && msg.requestId) {
          const pending = this.pendingRequests.get(msg.requestId);
          if (pending) {
            clearTimeout(pending.timeoutId);
            this.pendingRequests.delete(msg.requestId);
            if (msg.type === 'ERROR') {
              pending.reject(new Error(msg.error));
            } else {
              pending.resolve(msg);
            }
          }
        }
      };

      this.worker.onerror = (err) => {
        console.error('[SqlClient] Web Worker error:', err);
        this.terminateWorker('Web Worker encountered an unexpected error.');
      };

      // Trigger eager initialization with cache-busted ?v= URL when available
      const dbUrl = resolveDataUrl('/data/f1db-browser.sqlite', { versioned: true });
      this.worker.postMessage({ type: 'INIT', dbUrl } satisfies WorkerInMessage);
    }
    return this.worker;
  }

  private async ensureWorkerReady(): Promise<Worker> {
    const worker = this.getWorker();
    if (!this.isReady && this.readyPromise) {
      await this.readyPromise;
    }
    return worker;
  }

  private terminateWorker(reason: string) {
    if (this.readyTimeoutId) {
      clearTimeout(this.readyTimeoutId);
      this.readyTimeoutId = null;
    }
    this.isReady = false;
    if (this.rejectReady) {
      this.rejectReady(new Error(reason));
    }
    this.resolveReady = null;
    this.rejectReady = null;
    this.readyPromise = null;

    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    for (const [, pending] of this.pendingRequests.entries()) {
      clearTimeout(pending.timeoutId);
      pending.reject(new Error(reason));
    }
    this.pendingRequests.clear();
  }

  public resetForNewVersion(): void {
    this.cachedEntities = null;
    if (this.worker || this.readyPromise || this.isReady) {
      this.terminateWorker('Archive dataset updated; reloading SQLite database.');
    }
  }

  public async initDatabase(): Promise<void> {
    if (this.isNodeEnv()) {
      await this.initNodeEnvironment();
      return;
    }
    await this.ensureWorkerReady();
  }

  public async executeQuery(
    sql: string,
    params: (string | number)[] = [],
    options: SqlQueryOptions = {}
  ): Promise<HistorianQueryResult> {
    const { maxRows = 200, naturalPrompt } = options;

    // Direct in-process execution in Node / Vitest environment (Strictly unmocked)
    if (this.isNodeEnv()) {
      return this.executeNodeQuery(sql, params, maxRows, naturalPrompt);
    }

    // Await cold-start database download/deserialization before starting the 3,000 ms query timer
    const worker = await this.ensureWorkerReady();
    const requestId = `req_${++this.requestCounter}_${Date.now()}`;

    return new Promise<HistorianQueryResult>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        this.terminateWorker('Query execution timed out (exceeded 3,000 ms execution cap).');
        reject(new Error('Query execution timed out (exceeded 3,000 ms execution cap).'));
      }, QUERY_TIMEOUT_MS);

      this.pendingRequests.set(requestId, {
        resolve: (msg) => {
          if (msg.type === 'RESULT') {
            resolve({
              status: 'ok',
              queryTitle: naturalPrompt || 'Custom SQL Query',
              explanation: 'Executed verbatim in browser via SQLite-WASM Web Worker.',
              sql,
              params,
              columns: msg.columns,
              rows: msg.rows,
              rowCount: msg.rowCount,
              executionTimeMs: msg.executionTimeMs,
              source: 'sqlite_wasm',
              chartType: 'table',
              truncated: msg.truncated
            });
          } else {
            reject(new Error(`Unexpected worker message: ${msg.type}`));
          }
        },
        reject,
        timeoutId
      });

      worker.postMessage({
        type: 'QUERY',
        requestId,
        sql,
        params,
        maxRows
      } satisfies WorkerInMessage);
    });
  }

  private async executeNodeQuery(
    sql: string,
    params: (string | number)[],
    maxRows: number,
    naturalPrompt?: string
  ): Promise<HistorianQueryResult> {
    return this.getNodeBridge().execute(sql, params, maxRows, naturalPrompt);
  }

  public async getEntityIndex(): Promise<EntityIndex> {
    if (this.cachedEntities) {
      return this.cachedEntities;
    }

    if (this.isNodeEnv()) {
      this.cachedEntities = DEFAULT_ENTITY_INDEX;
      return this.cachedEntities;
    }

    try {
      const worker = await this.ensureWorkerReady();
      const requestId = `ent_${++this.requestCounter}_${Date.now()}`;

      const entities = await new Promise<EntityIndex | null>((resolve, reject) => {
        const timeoutId = setTimeout(() => {
          this.pendingRequests.delete(requestId);
          resolve(null);
        }, QUERY_TIMEOUT_MS);

        this.pendingRequests.set(requestId, {
          resolve: (msg) => {
            if (msg.type === 'ENTITIES_RESULT') {
              resolve(mergeCuratedEntityAliases(msg.entities));
            } else {
              resolve(null);
            }
          },
          reject,
          timeoutId
        });

        worker.postMessage({ type: 'ENTITIES', requestId } satisfies WorkerInMessage);
      });

      if (entities) {
        this.cachedEntities = entities;
        return entities;
      }
      return DEFAULT_ENTITY_INDEX;
    } catch {
      return DEFAULT_ENTITY_INDEX;
    }
  }
}

export const sqlClient = new SqlClient();
