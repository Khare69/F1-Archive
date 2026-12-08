import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extractTypedRowsAndColumns, disambiguateColumnNames } from '../sqliteResultUtils';
import { mergeCuratedEntityAliases } from '../sqlClient';

describe('sqliteResultUtils', () => {
  it('disambiguates duplicate SQL column names without clobbering', () => {
    expect(disambiguateColumnNames(['name', 'wins', 'name', 'name_2', 'name'])).toEqual([
      'name',
      'wins',
      'name_2',
      'name_2_2',
      'name_3',
    ]);
  });

  it('extracts rows positionally and infers column types consistently across all non-null values', () => {
    const mockRows: unknown[][] = [
      ['Lewis Hamilton', 'Mercedes', 103, 1],
      ['Max Verstappen', 'Red Bull', 63, 'DNF'],
      ['Charles Leclerc', 'Ferrari', null, 8],
    ];
    let idx = -1;
    const stmt = {
      getColumnNames: () => ['name', 'name', 'wins', 'finish'],
      step: () => {
        idx++;
        return idx < mockRows.length;
      },
      get: () => mockRows[idx],
    };

    const res = extractTypedRowsAndColumns(stmt, 200);
    expect(res.truncated).toBe(false);
    expect(res.columns.map((c) => ({ key: c.key, type: c.type }))).toEqual([
      { key: 'name', type: 'text' },
      { key: 'name_2', type: 'text' },
      { key: 'wins', type: 'number' },
      { key: 'finish', type: 'text' },
    ]);
    expect(res.rows[0]).toEqual({
      name: 'Lewis Hamilton',
      name_2: 'Mercedes',
      wins: 103,
      finish: 1,
    });
  });
});

describe('mergeCuratedEntityAliases', () => {
  it('preserves curated nicknames onto worker-loaded F1DB entities', () => {
    const merged = mergeCuratedEntityAliases({
      drivers: [
        { id: 'michael-schumacher', name: 'Michael Schumacher', surname: 'Schumacher', aliases: ['michael-schumacher'] },
        { id: 'sergio-perez', name: 'Sergio Pérez', surname: 'Pérez', aliases: ['sergio-perez'] },
      ],
      constructors: [
        { id: 'red-bull', name: 'Red Bull', aliases: ['red-bull'] },
      ],
      circuits: [
        { id: 'monza', name: 'Autodromo Nazionale Monza', aliases: ['monza'] },
        { id: 'bahrain', name: 'Bahrain International Circuit', aliases: ['bahrain'] },
      ],
    });

    const schumi = merged.drivers.find((d) => d.id === 'michael-schumacher');
    expect(schumi?.aliases).toContain('schumi');

    const checo = merged.drivers.find((d) => d.id === 'sergio-perez');
    expect(checo?.aliases).toContain('checo');

    const monza = merged.circuits.find((c) => c.id === 'monza');
    expect(monza?.aliases).toContain('temple of speed');

    const bahrain = merged.circuits.find((c) => c.id === 'bahrain');
    expect(bahrain?.aliases).toContain('sakhir');
  });
});

describe('SqlClient Worker Lifecycle', () => {
  const OriginalWorker = globalThis.Worker;

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    globalThis.Worker = OriginalWorker;
    vi.useRealTimers();
  });

  it('rejects executeQuery immediately on worker INIT error without waiting 15s and retries cleanly later', async () => {
    let workerInstanceCount = 0;
    class MockWorker {
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: Event) => void) | null = null;
      terminate = vi.fn();

      constructor() {
        workerInstanceCount++;
      }

      postMessage = vi.fn((msg: { type: string; requestId?: string }) => {
        const currentCount = workerInstanceCount;
        queueMicrotask(() => {
          if (msg.type === 'INIT') {
            if (currentCount === 1) {
              this.onmessage?.({ data: { type: 'ERROR', requestId: 'init', error: 'HTTP 503 fetching sqlite' } } as MessageEvent);
            } else {
              this.onmessage?.({ data: { type: 'READY', tableCount: 12, loadTimeMs: 42 } } as MessageEvent);
            }
          } else if (msg.type === 'QUERY') {
            this.onmessage?.({
              data: {
                type: 'RESULT',
                requestId: msg.requestId,
                columns: [{ key: 'cnt', label: 'Cnt', type: 'number' }],
                rows: [{ cnt: 77 }],
                rowCount: 1,
                truncated: false,
                executionTimeMs: 2,
              },
            } as MessageEvent);
          }
        });
      });
    }

    globalThis.Worker = MockWorker as unknown as typeof Worker;
    const { sqlClient } = await import('../sqlClient');

    await expect(sqlClient.executeQuery('SELECT 1')).rejects.toThrow('HTTP 503 fetching sqlite');
    const okRes = await sqlClient.executeQuery('SELECT 77 AS cnt');
    expect(okRes.rows).toEqual([{ cnt: 77 }]);
    expect(workerInstanceCount).toBe(2);
  });

  it('does not cache DEFAULT_ENTITY_INDEX when worker ENTITIES request fails', async () => {
    let entitiesCalls = 0;
    class MockWorker {
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: Event) => void) | null = null;
      terminate = vi.fn();

      postMessage = vi.fn((msg: { type: string; requestId?: string }) => {
        queueMicrotask(() => {
          if (msg.type === 'INIT') {
            this.onmessage?.({ data: { type: 'READY', tableCount: 12, loadTimeMs: 10 } } as MessageEvent);
          } else if (msg.type === 'ENTITIES') {
            entitiesCalls++;
            if (entitiesCalls === 1) {
              this.onmessage?.({ data: { type: 'ERROR', requestId: msg.requestId, error: 'Transient error' } } as MessageEvent);
            } else {
              this.onmessage?.({
                data: {
                  type: 'ENTITIES_RESULT',
                  requestId: msg.requestId,
                  entities: {
                    drivers: [{ id: 'custom-driver', name: 'Custom Driver', surname: 'Driver', aliases: ['custom-driver'] }],
                    constructors: [],
                    circuits: [],
                  },
                },
              } as MessageEvent);
            }
          }
        });
      });
    }

    globalThis.Worker = MockWorker as unknown as typeof Worker;
    const { sqlClient } = await import('../sqlClient');

    const first = await sqlClient.getEntityIndex();
    expect(first.drivers.some((d) => d.id === 'lewis-hamilton')).toBe(true);

    const second = await sqlClient.getEntityIndex();
    expect(second.drivers).toHaveLength(1);
    expect(second.drivers[0].id).toBe('custom-driver');
    expect(entitiesCalls).toBe(2);
  });

  it('recycles worker and resets readyPromise if the 15s cold-start timeout fires', async () => {
    vi.useFakeTimers();
    let workerCount = 0;
    const terminateMocks: ReturnType<typeof vi.fn>[] = [];

    class MockWorker {
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: Event) => void) | null = null;
      terminate = vi.fn();

      constructor() {
        workerCount++;
        terminateMocks.push(this.terminate);
      }

      postMessage = vi.fn((msg: { type: string; requestId?: string }) => {
        const currentWorker = workerCount;
        // Worker #1 hangs silently during INIT; Worker #2 initializes and serves queries
        if (currentWorker === 1) return;
        queueMicrotask(() => {
          if (msg.type === 'INIT') {
            this.onmessage?.({ data: { type: 'READY', tableCount: 12, loadTimeMs: 10 } } as MessageEvent);
          } else if (msg.type === 'QUERY') {
            this.onmessage?.({
              data: {
                type: 'RESULT',
                requestId: msg.requestId,
                columns: [{ key: 'ok', label: 'Ok', type: 'number' }],
                rows: [{ ok: 1 }],
                rowCount: 1,
                truncated: false,
                executionTimeMs: 1,
              },
            } as MessageEvent);
          }
        });
      });
    }

    globalThis.Worker = MockWorker as unknown as typeof Worker;
    const { sqlClient } = await import('../sqlClient');

    const hungPromise = sqlClient.executeQuery('SELECT 1');
    const rejectionCheck = expect(hungPromise).rejects.toThrow('cold-start initialization timed out');
    await vi.advanceTimersByTimeAsync(15050);
    await rejectionCheck;
    expect(terminateMocks[0]).toHaveBeenCalledTimes(1);

    vi.useRealTimers();
    const recovered = await sqlClient.executeQuery('SELECT 1 AS ok');
    expect(workerCount).toBe(2);
    expect(recovered.rows).toEqual([{ ok: 1 }]);
  });
});
