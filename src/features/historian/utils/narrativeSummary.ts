import type { HistorianQueryResult, QueryResultColumn } from '../types';

export interface NarrativeSummary {
  headline: string;
  detail: string;
}

const SKIP_METRIC_KEYS = new Set(['year', 'pos', 'position', 'round', 'first_title_year']);

function formatColUnit(col: QueryResultColumn): string {
  const key = col.key.toLowerCase();
  if (key.includes('pct') || col.type === 'percentage') return '%';
  if (key.includes('points') || key === 'margin_points') return ' pts';
  if (key.includes('age')) return ' yrs';
  if (key.includes('elevation')) return 'm';
  if (key === 'wins' || key === 'races_won') return ' wins';
  if (key === 'poles' || key === 'pole_wins') return ' poles';
  if (key === 'podiums' || key === 'podiums_in_season') return ' podiums';
  if (key === 'titles') return ' titles';
  if (key === 'starts') return ' starts';
  return ` ${col.label.toLowerCase()}`;
}

function pickPrimaryLabelColumn(columns: QueryResultColumn[]): QueryResultColumn | undefined {
  const preferredKeys = ['driver', 'champion', 'winner', 'constructor', 'circuit', 'name', 'decade', 'grand_prix'];
  for (const key of preferredKeys) {
    const found = columns.find((c) => c.key.toLowerCase() === key);
    if (found) return found;
  }
  return columns.find((c) => c.type === 'string' || c.type === 'text') || columns[0];
}

function pickPrimaryMetricColumn(
  columns: QueryResultColumn[],
  rows: Record<string, unknown>[]
): QueryResultColumn | undefined {
  const numericCols = columns.filter((c) => {
    const sample = rows[0]?.[c.key];
    return typeof sample === 'number' || c.type === 'number' || c.type === 'percentage';
  });
  const preferred = numericCols.find((c) => !SKIP_METRIC_KEYS.has(c.key.toLowerCase()));
  return preferred || numericCols[0];
}

/**
 * Translates any Historian SQLite query result into a concise 1-2 sentence plain-English takeaway.
 */
export function buildNarrativeSummary(result: HistorianQueryResult): NarrativeSummary {
  if (result.status === 'unrecognized') {
    return {
      headline: 'Could not match that question automatically.',
      detail: 'Try one of the suggested questions above or pick your filters in the Guided Question Builder.',
    };
  }

  if (result.status === 'error') {
    return {
      headline: 'Unable to complete that query.',
      detail: result.explanation || 'Adjust your filters or inspect the query syntax.',
    };
  }

  const rows = result.rows || [];
  const columns = result.columns || [];

  if (rows.length === 0) {
    return {
      headline: `No records matched "${result.queryTitle}".`,
      detail: 'Try broadening the era, driver, constructor, or circuit filters.',
    };
  }

  // Special case: Closest Title Battles
  if (rows[0] && 'margin_points' in rows[0] && 'champion' in rows[0] && 'runner_up' in rows[0]) {
    const top = rows[0];
    return {
      headline: `${top.year} saw the closest title finish in this view: ${top.champion} edged ${top.runner_up} by ${top.margin_points} pts.`,
      detail: `${rows.length} championship margin${rows.length === 1 ? '' : 's'} retrieved directly from verified F1DB season standings.`,
    };
  }

  // Special case: Season Championship Standings (pos + driver + points)
  if (rows[0] && 'pos' in rows[0] && 'driver' in rows[0] && 'points' in rows[0]) {
    const p1 = rows[0];
    const p2 = rows[1];
    const runnerText = p2 ? `, ahead of ${p2.driver} (${p2.points} pts)` : '';
    return {
      headline: `${p1.driver} led the classification at P1 with ${p1.points} pts${runnerText}.`,
      detail: `Showing the top ${rows.length} classified drivers from official season standings.`,
    };
  }

  // Special case: Race-by-race winner list at a circuit or year
  if (rows[0] && 'winner' in rows[0] && 'year' in rows[0]) {
    const latest = rows[0];
    const teamNote = latest.constructor ? ` for ${latest.constructor}` : '';
    return {
      headline: `${latest.winner} claimed victory in ${latest.year}${teamNote}${latest.grand_prix ? ` (${latest.grand_prix})` : ''}.`,
      detail: rows.length > 1
        ? `Showing ${rows.length} Grand Prix winners sorted chronologically.`
        : 'Verified official FIA Grand Prix classification.',
    };
  }

  // Single-row driver / constructor profile
  if (rows.length === 1) {
    const row = rows[0];
    const labelCol = pickPrimaryLabelColumn(columns);
    const subject = labelCol && row[labelCol.key] != null ? String(row[labelCol.key]) : result.queryTitle;
    const stats: string[] = [];
    for (const col of columns) {
      if (labelCol && col.key === labelCol.key) continue;
      const val = row[col.key];
      if (typeof val === 'number') {
        stats.push(`${val}${formatColUnit(col)}`);
      }
      if (stats.length >= 4) break;
    }
    return {
      headline: stats.length > 0 ? `${subject}: ${stats.join(', ')}.` : `${subject} record loaded.`,
      detail: result.explanation,
    };
  }

  // 2-row comparison (e.g. Senna vs Prost)
  if (rows.length === 2) {
    const labelCol = pickPrimaryLabelColumn(columns);
    const metricCol = pickPrimaryMetricColumn(columns, rows);
    if (labelCol && metricCol) {
      const aName = String(rows[0][labelCol.key] ?? 'Driver A');
      const bName = String(rows[1][labelCol.key] ?? 'Driver B');
      const aVal = rows[0][metricCol.key];
      const bVal = rows[1][metricCol.key];
      const unit = formatColUnit(metricCol);
      const winsSnippet =
        'wins' in rows[0] && metricCol.key !== 'wins'
          ? ` (${rows[0].wins} vs ${rows[1].wins} wins)`
          : '';
      return {
        headline: `${aName} leads ${bName} with ${aVal}${unit} vs ${bVal}${unit}${winsSnippet}.`,
        detail: result.explanation,
      };
    }
  }

  // Multi-row leaderboard
  const labelCol = pickPrimaryLabelColumn(columns);
  const metricCol = pickPrimaryMetricColumn(columns, rows);
  if (labelCol && metricCol) {
    const unit = formatColUnit(metricCol);
    const r1 = rows[0];
    const r2 = rows[1];
    const r3 = rows[2];
    const name1 = String(r1[labelCol.key] ?? '#1');
    const val1 = r1[metricCol.key];
    const name2 = r2 ? String(r2[labelCol.key] ?? '#2') : '';
    const val2 = r2?.[metricCol.key];
    const name3 = r3 ? String(r3[labelCol.key] ?? '#3') : '';
    const val3 = r3?.[metricCol.key];

    const followUp = r2 && r3
      ? `, followed by ${name2} (${val2}${unit}) and ${name3} (${val3}${unit})`
      : r2
      ? `, ahead of ${name2} (${val2}${unit})`
      : '';

    return {
      headline: `${name1} leads "${result.queryTitle}" with ${val1}${unit}${followUp}.`,
      detail: `Computed over ${rows.length} returned records in ${result.executionTimeMs} ms.`,
    };
  }

  return {
    headline: `${rows.length} historical record${rows.length === 1 ? '' : 's'} returned for ${result.queryTitle}.`,
    detail: result.explanation,
  };
}
