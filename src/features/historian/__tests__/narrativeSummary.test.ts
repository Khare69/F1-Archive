import { describe, it, expect } from 'vitest';
import { buildNarrativeSummary } from '../utils/narrativeSummary';
import type { HistorianQueryResult } from '../types';

const baseResult = (overrides: Partial<HistorianQueryResult>): HistorianQueryResult => ({
  status: 'ok',
  queryTitle: 'Sample Query',
  explanation: 'Verified F1DB statistics.',
  sql: 'SELECT 1;',
  columns: [],
  rows: [],
  rowCount: 0,
  executionTimeMs: 4,
  source: 'sqlite_wasm',
  chartType: 'table',
  ...overrides,
});

describe('narrativeSummary (buildNarrativeSummary)', () => {
  it('summarizes multi-row leaderboard results with runner-up context', () => {
    const summary = buildNarrativeSummary(
      baseResult({
        queryTitle: 'Top All-Time Winners',
        columns: [
          { key: 'driver', label: 'DRIVER', type: 'string' },
          { key: 'wins', label: 'WINS', type: 'number' },
        ],
        rows: [
          { driver: 'Lewis Hamilton', wins: 105 },
          { driver: 'Michael Schumacher', wins: 91 },
          { driver: 'Max Verstappen', wins: 63 },
        ],
        rowCount: 3,
        executionTimeMs: 6,
      })
    );

    expect(summary.headline).toContain('Lewis Hamilton leads "Top All-Time Winners" with 105 wins');
    expect(summary.headline).toContain('Michael Schumacher (91 wins)');
    expect(summary.detail).toContain('3 returned records');
  });

  it('summarizes single-row driver career profiles concisely', () => {
    const summary = buildNarrativeSummary(
      baseResult({
        queryTitle: 'Fernando Alonso Career Overview',
        columns: [
          { key: 'name', label: 'NAME', type: 'string' },
          { key: 'titles', label: 'TITLES', type: 'number' },
          { key: 'wins', label: 'WINS', type: 'number' },
        ],
        rows: [{ name: 'Fernando Alonso', titles: 2, wins: 32 }],
        rowCount: 1,
      })
    );

    expect(summary.headline).toBe('Fernando Alonso: 2 titles, 32 wins.');
    expect(summary.detail).toBe('Verified F1DB statistics.');
  });

  it('summarizes 2-row head-to-head comparisons', () => {
    const summary = buildNarrativeSummary(
      baseResult({
        queryTitle: '1988 Senna vs Prost',
        columns: [
          { key: 'driver', label: 'DRIVER', type: 'string' },
          { key: 'official_points', label: 'OFFICIAL_POINTS', type: 'number' },
          { key: 'wins', label: 'WINS', type: 'number' },
        ],
        rows: [
          { driver: 'Ayrton Senna', official_points: 90, wins: 8 },
          { driver: 'Alain Prost', official_points: 87, wins: 7 },
        ],
        rowCount: 2,
      })
    );

    expect(summary.headline).toContain('Ayrton Senna leads Alain Prost with 90 pts vs 87 pts (8 vs 7 wins)');
  });

  it('summarizes closest championship title battles', () => {
    const summary = buildNarrativeSummary(
      baseResult({
        queryTitle: 'Closest Title Battles',
        columns: [
          { key: 'year', label: 'YEAR', type: 'number' },
          { key: 'champion', label: 'CHAMPION', type: 'string' },
          { key: 'runner_up', label: 'RUNNER_UP', type: 'string' },
          { key: 'margin_points', label: 'MARGIN_POINTS', type: 'number' },
        ],
        rows: [{ year: 1984, champion: 'Niki Lauda', runner_up: 'Alain Prost', margin_points: 0.5 }],
        rowCount: 1,
      })
    );

    expect(summary.headline).toContain('1984 saw the closest title finish');
    expect(summary.headline).toContain('Niki Lauda edged Alain Prost by 0.5 pts');
  });

  it('handles empty, unrecognized, and error states cleanly', () => {
    expect(buildNarrativeSummary(baseResult({ status: 'unrecognized' })).headline).toContain(
      'Could not match'
    );
    expect(buildNarrativeSummary(baseResult({ status: 'error', explanation: 'Syntax error' })).detail).toBe(
      'Syntax error'
    );
    expect(buildNarrativeSummary(baseResult({ rows: [], rowCount: 0 })).headline).toContain(
      'No records matched'
    );
  });
});
