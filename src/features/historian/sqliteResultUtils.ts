import type { ColumnType, QueryResultColumn } from './types';

export interface SqliteRowStatement {
  getColumnNames: () => string[];
  step: () => boolean;
  get: (target: unknown[]) => unknown[];
}

/**
 * Disambiguates duplicate SQL column names (e.g. `SELECT d.name, c.name`)
 * by appending `_2`, `_3`, etc., ensuring unique object keys.
 */
export function disambiguateColumnNames(rawNames: string[]): string[] {
  const used = new Set<string>();
  return rawNames.map((rawName) => {
    const base = rawName || 'column';
    if (!used.has(base)) {
      used.add(base);
      return base;
    }
    let suffix = 2;
    let candidate = `${base}_${suffix}`;
    while (used.has(candidate)) {
      suffix++;
      candidate = `${base}_${suffix}`;
    }
    used.add(candidate);
    return candidate;
  });
}

/**
 * Reads rows positionally from a prepared SQLite statement using integer column indexes,
 * avoiding key collisions and inferring column types across all non-null values.
 */
export function extractTypedRowsAndColumns(
  stmt: SqliteRowStatement,
  maxRows: number
): {
  columns: QueryResultColumn[];
  rows: Record<string, unknown>[];
  truncated: boolean;
} {
  const columnKeys = disambiguateColumnNames(stmt.getColumnNames());
  const seenTypes: Array<Set<'boolean' | 'number' | 'text'>> = columnKeys.map(() => new Set());
  const rows: Record<string, unknown>[] = [];
  let count = 0;

  while (stmt.step()) {
    count++;
    if (count > maxRows) {
      break;
    }

    const values = stmt.get([]);
    const rowObj: Record<string, unknown> = {};

    for (let i = 0; i < columnKeys.length; i++) {
      const key = columnKeys[i];
      const val = values[i];
      rowObj[key] = val;

      if (val !== undefined && val !== null) {
        if (typeof val === 'boolean') {
          seenTypes[i].add('boolean');
        } else if (typeof val === 'number') {
          seenTypes[i].add('number');
        } else {
          seenTypes[i].add('text');
        }
      }
    }

    rows.push(rowObj);
  }

  const columns: QueryResultColumn[] = columnKeys.map((key, i) => {
    const types = seenTypes[i];
    let inferredType: ColumnType = 'text';
    if (types.size === 1) {
      if (types.has('boolean')) inferredType = 'boolean';
      else if (types.has('number')) inferredType = 'number';
    }
    return {
      key,
      label: key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      type: inferredType
    };
  });

  return {
    columns,
    rows,
    truncated: count > maxRows
  };
}
