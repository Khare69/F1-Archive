import fs from 'node:fs';
import path from 'node:path';
import sqlite3Init from '@sqlite.org/sqlite-wasm';
import type { HistorianQueryResult } from '../features/historian/types';
import { extractTypedRowsAndColumns, type SqliteRowStatement } from '../features/historian/sqliteResultUtils';

export interface NodeSqliteBridge {
  init: () => Promise<void>;
  execute: (
    sql: string,
    params: (string | number)[],
    maxRows: number,
    naturalPrompt?: string
  ) => Promise<HistorianQueryResult>;
}

interface SqlitePreparedStmt extends SqliteRowStatement {
  bind: (params: (string | number)[]) => void;
  finalize: () => void;
}

interface SqliteDb {
  exec: (sql: string) => void;
  prepare: (sql: string) => SqlitePreparedStmt;
}

let nodeDbInstance: SqliteDb | null = null;
let nodeInitPromise: Promise<void> | null = null;

async function initNodeSqlite(): Promise<void> {
  if (nodeDbInstance) return;
  if (nodeInitPromise) return nodeInitPromise;

  nodeInitPromise = (async () => {
    const sqlite3 = await sqlite3Init();
    const possiblePaths = [
      path.resolve(process.cwd(), 'public', 'data', 'f1db-browser.sqlite'),
      path.resolve(process.cwd(), '..', 'public', 'data', 'f1db-browser.sqlite'),
    ];

    const dbFile = possiblePaths.find((p) => fs.existsSync(p));
    if (!dbFile) {
      throw new Error(`f1db-browser.sqlite not found for Node test runner in ${possiblePaths.join(' or ')}`);
    }

    const buf = fs.readFileSync(dbFile);
    const u8 = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    const ptr = sqlite3.wasm.allocFromTypedArray(u8);
    const db = new sqlite3.oo1.DB() as unknown as SqliteDb;

    const rc = sqlite3.capi.sqlite3_deserialize(
      db as never,
      'main',
      ptr,
      u8.byteLength,
      u8.byteLength,
      sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite3.capi.SQLITE_DESERIALIZE_READONLY
    );

    if (rc !== 0) {
      throw new Error(`sqlite3_deserialize failed in Node with code ${rc}`);
    }

    db.exec('PRAGMA query_only = ON;');
    nodeDbInstance = db;
  })();

  return nodeInitPromise;
}

async function executeNodeSqlite(
  sql: string,
  params: (string | number)[],
  maxRows: number,
  naturalPrompt?: string
): Promise<HistorianQueryResult> {
  await initNodeSqlite();
  const startTime = performance.now();
  const stmt = nodeDbInstance!.prepare(sql.trim());

  try {
    if (params.length > 0) {
      stmt.bind(params);
    }

    const { columns, rows, truncated } = extractTypedRowsAndColumns(stmt, maxRows);

    return {
      status: 'ok',
      queryTitle: naturalPrompt || 'Custom SQL Query',
      explanation: 'Executed verbatim via SQLite-WASM.',
      sql,
      params,
      columns,
      rows,
      rowCount: rows.length,
      executionTimeMs: Math.round(performance.now() - startTime),
      source: 'sqlite_wasm',
      chartType: 'table',
      truncated,
    };
  } finally {
    stmt.finalize();
  }
}

(globalThis as { __f1ArchiveSqliteBridge?: NodeSqliteBridge }).__f1ArchiveSqliteBridge = {
  init: initNodeSqlite,
  execute: executeNodeSqlite,
};
