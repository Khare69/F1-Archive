import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  HISTORIAN_PRESETS,
  executePreset,
  executeRawSql,
  executeNaturalLanguageQuery,
  executeCompiledQuery,
  type CompiledVisualQuery,
  type HistorianQueryResult,
  type QueryResultColumn
} from './historianEngine';
import { DEFAULT_ENTITY_INDEX, formatSqlWithBoundParamsForDisplay } from './nlParser';
import { sqlClient } from './sqlClient';
import { SqlEditorPane } from './components/SqlEditorPane';
import { VisualQueryBuilder } from './components/VisualQueryBuilder';
import { buildNarrativeSummary } from './utils/narrativeSummary';
import {
  serializeResultsToCsv,
  serializeResultsToJson,
  triggerBlobDownload
} from './utils/exportResults';
import { usePageMeta } from '../../hooks/usePageMeta';
import { useExperienceMode } from '../../contexts/ExperienceModeContext';
import { exportPosterAsPng } from '../../utils/posterExport';
import type { EntityIndex } from './types';

const QUICK_RADIO_PROMPTS = [
  'Lewis Hamilton career stats',
  'Ferrari championship history',
  'Monza Temple of Speed masters',
  '1988 Senna vs Prost title battle',
  'Youngest world champions',
  'Top 10 all-time Grand Prix winners'
];

const ORDINAL_OR_DATE_KEY_RE = /^(pos|position|rank|year|round|grid|season)$/i;

/**
 * Selects the best categorical label column and quantitative metric column
 * for bar charts and PNG poster exports, skipping ordinal/year columns.
 */
export function pickHistorianChartColumns(columns: QueryResultColumn[]): {
  labelCol?: QueryResultColumn;
  numericCol?: QueryResultColumn;
} {
  if (columns.length === 0) return {};
  const labelCol =
    columns.find((c) => c.type !== 'number' && c.type !== 'boolean') || columns[0];
  const numericCol =
    [...columns]
      .reverse()
      .find((c) => c.type === 'number' && !ORDINAL_OR_DATE_KEY_RE.test(c.key)) ||
    columns.find((c) => c.type === 'number' && c.key !== labelCol.key) ||
    columns.find((c) => c.key !== labelCol.key) ||
    columns[1] ||
    columns[0];
  return { labelCol, numericCol };
}

export const RaceHistorian: React.FC = () => {
  const { isDeveloper } = useExperienceMode();
  const [searchParams] = useSearchParams();
  const [naturalInput, setNaturalInput] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [activeViewMode, setActiveViewMode] = useState<'chart' | 'table'>('table');
  const [showSqlEditor, setShowSqlEditor] = useState<boolean>(isDeveloper);
  const [entities, setEntities] = useState<EntityIndex>(DEFAULT_ENTITY_INDEX);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Sync default SQL pane visibility when switching into/out of Dev mode
  useEffect(() => {
    setShowSqlEditor(isDeveloper);
  }, [isDeveloper]);

  // Initial state from preset #1
  const [editorSql, setEditorSql] = useState<string>(HISTORIAN_PRESETS[0].sql);
  const [queryResult, setQueryResult] = useState<HistorianQueryResult>(() => ({
    status: 'ok',
    queryTitle: HISTORIAN_PRESETS[0].title,
    explanation: HISTORIAN_PRESETS[0].explanation,
    sql: HISTORIAN_PRESETS[0].sql,
    columns: HISTORIAN_PRESETS[0].columns,
    rows: [],
    rowCount: 0,
    executionTimeMs: 0,
    source: 'sqlite_wasm',
    chartType: HISTORIAN_PRESETS[0].chartType
  }));

  const latestRequestIdRef = useRef<number>(0);
  const manualViewOverrideRef = useRef<boolean>(false);
  const lastRetryRef = useRef<(() => void) | null>(null);

  // Populate live entity dropdowns from SQLite-WASM
  useEffect(() => {
    let active = true;
    sqlClient
      .getEntityIndex()
      .then((idx) => {
        if (active && idx.drivers.length > 0) {
          setEntities(idx);
        }
      })
      .catch(() => {
        // Fallback remains DEFAULT_ENTITY_INDEX
      });
    return () => {
      active = false;
    };
  }, []);

  // Filtered preset chips
  const filteredPresets = useMemo(() => {
    if (activeCategory === 'all') return HISTORIAN_PRESETS;
    return HISTORIAN_PRESETS.filter((p) => p.category === activeCategory);
  }, [activeCategory]);

  const narrative = useMemo(() => buildNarrativeSummary(queryResult), [queryResult]);

  const runNaturalQuery = useCallback(async (queryText: string) => {
    if (!queryText.trim()) return;
    lastRetryRef.current = () => runNaturalQuery(queryText);
    const reqId = ++latestRequestIdRef.current;
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const res = await executeNaturalLanguageQuery(queryText);
      if (reqId === latestRequestIdRef.current) {
        setQueryResult(res);
        if (!manualViewOverrideRef.current) {
          setActiveViewMode(res.chartType === 'bar' ? 'chart' : 'table');
        }
        if (res.status !== 'unrecognized' && res.sql) {
          const displaySql = formatSqlWithBoundParamsForDisplay(res.sql, res.params || []);
          setEditorSql(displaySql);
        }
      }
    } catch (err: unknown) {
      if (reqId === latestRequestIdRef.current) {
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMessage(msg);
      }
    } finally {
      if (reqId === latestRequestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  const handleRunVisualQuery = useCallback(async (compiled: CompiledVisualQuery) => {
    lastRetryRef.current = () => handleRunVisualQuery(compiled);
    manualViewOverrideRef.current = false;
    const reqId = ++latestRequestIdRef.current;
    setIsLoading(true);
    setErrorMessage(null);
    setEditorSql(formatSqlWithBoundParamsForDisplay(compiled.sql, compiled.params));

    try {
      const res = await executeCompiledQuery(compiled);
      if (reqId === latestRequestIdRef.current) {
        setQueryResult(res);
        if (!manualViewOverrideRef.current) {
          setActiveViewMode(res.chartType === 'bar' ? 'chart' : 'table');
        }
      }
    } catch (err: unknown) {
      if (reqId === latestRequestIdRef.current) {
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMessage(msg);
      }
    } finally {
      if (reqId === latestRequestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  const handleSelectPreset = useCallback(async (presetId: string) => {
    const preset = HISTORIAN_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;

    lastRetryRef.current = () => handleSelectPreset(presetId);
    setNaturalInput(preset.naturalPrompt);
    setEditorSql(preset.sql);
    const reqId = ++latestRequestIdRef.current;
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const res = await executePreset(preset.id);
      if (reqId === latestRequestIdRef.current) {
        setQueryResult(res);
        if (!manualViewOverrideRef.current) {
          setActiveViewMode(res.chartType === 'bar' ? 'chart' : 'table');
        }
      }
    } catch (err: unknown) {
      if (reqId === latestRequestIdRef.current) {
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMessage(msg);
      }
    } finally {
      if (reqId === latestRequestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  const handleRunRawSql = useCallback(async (sqlToRun: string) => {
    if (!sqlToRun.trim()) return;
    lastRetryRef.current = () => handleRunRawSql(sqlToRun);
    manualViewOverrideRef.current = false;
    const reqId = ++latestRequestIdRef.current;
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const res = await executeRawSql(sqlToRun);
      if (reqId === latestRequestIdRef.current) {
        setQueryResult(res);
        if (!manualViewOverrideRef.current) {
          setActiveViewMode(res.chartType === 'bar' ? 'chart' : 'table');
        }
      }
    } catch (err: unknown) {
      if (reqId === latestRequestIdRef.current) {
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMessage(msg);
      }
    } finally {
      if (reqId === latestRequestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  // Hydrate query from URL (?q= / ?preset=), supporting subsequent SearchPalette -> Historian navigations
  const initialMountHandledRef = useRef(false);
  const lastHandledUrlQueryRef = useRef<string | null>(null);
  useEffect(() => {
    const urlQuery = searchParams.get('q')?.trim() || '';
    const urlPreset = searchParams.get('preset')?.trim() || '';

    if (!initialMountHandledRef.current) {
      initialMountHandledRef.current = true;
      if (urlQuery) {
        lastHandledUrlQueryRef.current = urlQuery;
        setNaturalInput(urlQuery);
        runNaturalQuery(urlQuery);
      } else if (urlPreset && HISTORIAN_PRESETS.some((p) => p.id === urlPreset)) {
        handleSelectPreset(urlPreset);
      } else {
        handleSelectPreset(HISTORIAN_PRESETS[0].id);
      }
      return;
    }

    if (urlQuery && urlQuery !== lastHandledUrlQueryRef.current) {
      lastHandledUrlQueryRef.current = urlQuery;
      manualViewOverrideRef.current = false;
      setNaturalInput(urlQuery);
      runNaturalQuery(urlQuery);
    }
  }, [searchParams, runNaturalQuery, handleSelectPreset]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!naturalInput.trim()) return;
    manualViewOverrideRef.current = false;
    runNaturalQuery(naturalInput);
  };

  const handleQuickRadioPrompt = (prompt: string) => {
    manualViewOverrideRef.current = false;
    setNaturalInput(prompt);
    runNaturalQuery(prompt);
  };

  const handleExportCsv = useCallback(() => {
    if (!queryResult || queryResult.rows.length === 0) return;
    const csv = serializeResultsToCsv(queryResult.columns, queryResult.rows);
    const filename = `${queryResult.queryTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_results.csv`;
    triggerBlobDownload(csv, filename, 'text/csv;charset=utf-8;');
  }, [queryResult]);

  const handleExportJson = useCallback(() => {
    if (!queryResult) return;
    const json = serializeResultsToJson(queryResult);
    const filename = `${queryResult.queryTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_results.json`;
    triggerBlobDownload(json, filename, 'application/json;charset=utf-8;');
  }, [queryResult]);

  const chartColumns = useMemo(
    () => pickHistorianChartColumns(queryResult.columns),
    [queryResult.columns]
  );

  const chartMaxVal = useMemo(() => {
    const numKey = chartColumns.numericCol?.key;
    if (!numKey || queryResult.rows.length === 0) return 1;
    let max = 1;
    for (const r of queryResult.rows) {
      const v = r[numKey];
      if (typeof v === 'number' && Number.isFinite(v) && v > max) {
        max = v;
      }
    }
    return max;
  }, [queryResult.rows, chartColumns.numericCol]);

  const handleExportPoster = async () => {
    setIsExporting(true);
    try {
      const primaryCol = chartColumns.labelCol?.key || 'driver';
      const numericCol = chartColumns.numericCol;
      await exportPosterAsPng({
        title: queryResult.queryTitle.toUpperCase(),
        subtitle: queryResult.explanation,
        rows: queryResult.rows.slice(0, 10).map((row, idx) => {
          const label = String(row[primaryCol] || `Entry #${idx + 1}`);
          const val = numericCol ? row[numericCol.key] : undefined;
          const colLabel = numericCol ? ` ${numericCol.label}` : '';
          return {
            label: `#${idx + 1} ${label}`,
            value: `${val !== undefined ? String(val) : ''}${colLabel}`,
            color: idx === 0 ? '#FFD700' : idx === 1 ? '#00D2FF' : '#00E701'
          };
        }),
        footerNote: 'Generated by F1 Archive Race Historian • Educational and non-commercial research'
      });
    } finally {
      setIsExporting(false);
    }
  };

  usePageMeta({
    title: 'F1 Archive Historian — Ask Any Question (1950–2026)',
    description:
      'Ask questions about 77 seasons of Formula 1 history in plain English or via guided filters. Inspect verified stats, charts, and optional SQL.',
    canonicalPath: '/historian'
  });

  return (
    <div className="historian-page-root flex flex-col gap-6 py-6 w-full max-w-[1920px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 min-w-0 text-white">
      {/* Page Header */}
      <header className="historian-header flex flex-col gap-5 p-6 bg-[#11151E] border border-white/10 rounded-lg relative shadow-xl">
        <div className="historian-title-row flex justify-between items-start flex-wrap gap-4">
          <div className="historian-title-box flex flex-col gap-1">
            <span className="historian-badge font-mono text-xs text-[#00D2FF] tracking-wider font-bold">
              // EXPLAINABLE FORMULA 1 RESEARCHER
            </span>
            <h1 className="historian-title font-black text-2xl sm:text-3xl tracking-tight text-white m-0">
              F1 ARCHIVE HISTORIAN
            </h1>
            <p className="historian-subtitle text-sm text-[#94A3B8]">
              Ask any question about 77 years of Formula 1 (1950–2026) — in plain English or via guided filters.
            </p>
          </div>

          <div className="historian-status-box flex flex-col items-end gap-1.5">
            <span className="engine-status-pill client inline-flex items-center gap-2 px-3 py-1.5 bg-[#181E2A] border border-[#00D2FF]/30 text-[#00D2FF] text-xs font-mono tracking-wider rounded-[2px]">
              <span className="status-dot cyan w-2 h-2 rounded-full bg-[#00D2FF] shadow-[0_0_8px_rgba(0,210,255,0.6)]"></span>
              SQLITE-WASM (LOCAL)
            </span>
            {isLoading && <span className="telemetry-hint font-mono text-[11px] text-[#6e7681]">EXECUTING QUERY...</span>}
          </div>
        </div>

        {/* Natural Language Search Input */}
        <form onSubmit={handleSearchSubmit} className="historian-search-form flex flex-col md:flex-row gap-3 w-full">
          <div className="historian-search-input-box flex items-center flex-1 bg-[#090B10] border border-white/10 px-3 py-2 rounded-[2px] transition-all focus-within:border-[#00D2FF] focus-within:ring-1 focus-within:ring-[#00D2FF]/40">
            <span className="search-icon mr-2 text-sm opacity-70">🔍</span>
            <input
              type="text"
              className="historian-text-input flex-1 bg-transparent border-none outline-none text-white font-mono text-sm placeholder:text-[#6e7681]"
              placeholder="Ask any F1 question (e.g., 'Who won Monaco in 2024?', 'Ferrari wins in the 2000s', 'Compare Hamilton and Verstappen')..."
              value={naturalInput}
              onChange={(e) => setNaturalInput(e.target.value)}
              aria-label="Natural language Formula 1 query"
            />
            {naturalInput && (
              <button
                type="button"
                className="clear-input-btn bg-transparent border-none text-[#8b949e] text-lg cursor-pointer px-1 leading-none hover:text-white"
                onClick={() => setNaturalInput('')}
                aria-label="Clear query"
              >
                ×
              </button>
            )}
          </div>

          <button
            type="submit"
            className="query-submit-btn whitespace-nowrap px-5 py-2.5 bg-[#00D2FF] text-[#05070C] font-bold border-none cursor-pointer font-mono text-xs tracking-wider uppercase transition-all hover:bg-white hover:shadow-[0_0_12px_rgba(0,210,255,0.6)] rounded-[2px]"
            disabled={isLoading}
            aria-label="Ask Historian"
          >
            <span>{isLoading ? 'RESEARCHING...' : 'Ask Historian'}</span>
          </button>
        </form>

        {/* No-Code Guided Visual Question Builder */}
        <VisualQueryBuilder
          entities={entities}
          onExecute={handleRunVisualQuery}
          isLoading={isLoading}
        />

        {/* Suggested Historical Prompts Bar */}
        <div className="quick-radio-bar flex items-center gap-2 flex-wrap text-xs font-mono">
          <span className="radio-label text-[11px] font-mono text-[#8494AB]">POPULAR QUESTIONS:</span>
          {QUICK_RADIO_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="quick-radio-pill px-2.5 py-1 rounded-[2px] bg-white/[0.03] border border-white/10 text-slate-300 font-mono text-xs hover:border-[#00D2FF]/40 hover:text-white hover:bg-white/[0.08] transition-colors"
              onClick={() => handleQuickRadioPrompt(prompt)}
            >
              &quot;{prompt}&quot;
            </button>
          ))}
        </div>

        {/* Category Filter Pills */}
        <div className="historian-categories-row flex items-center gap-2 flex-wrap text-xs font-mono">
          <span className="filter-label text-[11px] font-mono text-[#8494AB]">TOPICS:</span>
          {['all', 'drivers', 'constructors', 'circuits', 'championships', 'historical_records'].map((cat) => (
            <button
              key={cat}
              type="button"
              className={`category-pill px-3 py-1 rounded-[2px] font-mono text-xs transition-colors border ${
                activeCategory === cat
                  ? 'active bg-[#00D2FF]/20 text-[#00D2FF] border-[#00D2FF]/50 font-bold'
                  : 'bg-white/[0.02] text-[#8494AB] border-white/10 hover:text-white hover:bg-white/[0.06]'
              }`}
              onClick={() => setActiveCategory(cat)}
            >
              {cat.replace('_', ' ').toUpperCase()}
            </button>
          ))}
        </div>

        {/* Presets Chips Carousel */}
        <div className="presets-chips-container flex flex-wrap items-center gap-2 pb-1">
          {filteredPresets.map((preset) => {
            const isSelected = queryResult.queryTitle === preset.title;
            return (
              <button
                key={preset.id}
                type="button"
                className={`preset-chip flex items-center gap-2 whitespace-nowrap rounded-[2px] px-3 py-1.5 font-mono text-xs border transition-all ${
                  isSelected
                    ? 'selected bg-white/15 text-white font-bold ring-1 ring-white/30 border-white/30'
                    : 'bg-white/[0.02] text-[#8494AB] border-white/5 hover:bg-white/[0.06] hover:text-white'
                }`}
                onClick={() => {
                  manualViewOverrideRef.current = false;
                  handleSelectPreset(preset.id);
                }}
              >
                <span className="preset-chip-title">{preset.title}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content Area: Full-Width Results by default in Learn/Pro, Dual-Pane in Dev or when SQL expanded */}
      <section
        aria-label="Historian query workspace"
        className={`historian-lab-grid grid grid-cols-1 gap-6 items-start w-full min-w-0 ${
          showSqlEditor ? 'lg:grid-cols-2' : ''
        }`}
      >
        {/* Collapsible Live CodeMirror SQL Inspector */}
        {showSqlEditor && (
          <section
            className="sql-inspector-card w-full min-w-0 flex flex-col bg-[#11151E] border border-white/10 rounded-lg overflow-hidden shadow-xl"
            aria-label="Generated SQL Inspector"
          >
            <div className="card-header-bar flex items-center justify-between p-3.5 bg-[#181E2A] border-b border-white/10 flex-wrap gap-2">
              <div className="card-header-title flex items-center gap-2 font-mono text-xs font-bold text-white tracking-wider">
                <span className="w-2 h-2 rounded-full bg-[#00D2FF] shadow-[0_0_8px_rgba(0,210,255,0.6)]"></span>
                <span>LIVE SQL EDITOR // TRANSLATION LOGIC</span>
              </div>
              <button
                type="button"
                onClick={() => setShowSqlEditor(false)}
                className="px-2 py-1 rounded text-[11px] font-mono text-[#8494AB] border border-white/10 hover:text-white hover:bg-white/5"
              >
                Hide SQL
              </button>
            </div>

            <SqlEditorPane
              value={editorSql}
              onChange={setEditorSql}
              onRun={handleRunRawSql}
              isRunning={isLoading}
              executionTimeMs={queryResult.executionTimeMs}
              rowCount={queryResult.rowCount}
              errorMessage={errorMessage}
            />

            <div className="query-explanation-box p-4 bg-white/[0.02] border-b border-white/5 flex flex-col gap-1.5">
              <div className="explanation-title font-mono text-[11px] text-[#00D2FF] font-bold tracking-wider">
                // TRANSLATION &amp; ERA LOGIC
              </div>
              <p className="explanation-text font-mono text-xs text-[#94A3B8] leading-relaxed m-0">
                {queryResult.explanation}
              </p>
            </div>

            <div className="query-metrics-bar flex items-center gap-2 px-4 py-2.5 bg-[#090B10] font-mono text-xs text-[#6e7681]">
              <span>
                ROWS: <strong className="text-white">{queryResult.rowCount}</strong>
              </span>
              <span>•</span>
              <span>
                LATENCY: <strong className="text-white">{queryResult.executionTimeMs} ms</strong>
              </span>
              <span>•</span>
              <span>
                SOURCE: <strong className="text-white">{queryResult.source.toUpperCase()}</strong>
              </span>
              {queryResult.truncated && (
                <span className="truncated-badge ml-auto px-2 py-0.5 rounded-[2px] bg-amber-500/10 text-amber-300 border border-amber-500/30 font-mono text-[10px]">
                  TRUNCATED AT 200 ROWS
                </span>
              )}
            </div>
          </section>
        )}

        {/* Answer Summary + Result Table & Bar Chart */}
        <section
          className="query-results-card w-full min-w-0 flex flex-col bg-[#11151E] border border-white/10 rounded-lg overflow-hidden shadow-xl"
          aria-label="Query Results & Charts"
        >
          <div className="card-header-bar flex items-center justify-between p-3.5 bg-[#181E2A] border-b border-white/10 flex-wrap gap-2">
            <div className="card-header-title flex items-center gap-2 font-mono text-xs font-bold text-white tracking-wider">
              <span className="w-2 h-2 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.6)]"></span>
              <span>QUERY RESULTS: {queryResult.queryTitle.toUpperCase()}</span>
            </div>

            <div className="view-mode-toggle-group flex items-center flex-wrap gap-2 font-mono text-xs">
              <button
                type="button"
                className="export-csv-pill px-2.5 py-1 rounded-[2px] bg-white/5 border border-white/10 text-slate-300 hover:text-white hover:bg-white/10 transition-colors font-mono text-xs disabled:opacity-40 disabled:cursor-not-allowed"
                onClick={handleExportCsv}
                disabled={queryResult.rows.length === 0}
                title="Export query results as CSV"
              >
                📊 EXPORT CSV
              </button>
              <button
                type="button"
                className="export-json-pill px-2.5 py-1 rounded-[2px] bg-white/5 border border-white/10 text-slate-300 hover:text-white hover:bg-white/10 transition-colors font-mono text-xs disabled:opacity-40 disabled:cursor-not-allowed"
                onClick={handleExportJson}
                disabled={queryResult.rows.length === 0}
                title="Export query results as JSON"
              >
                📄 EXPORT JSON
              </button>
              <button
                type="button"
                className="export-poster-pill px-2.5 py-1 rounded-[2px] bg-white/5 border border-white/10 text-slate-300 hover:text-white hover:bg-white/10 transition-colors font-mono text-xs disabled:opacity-40 disabled:cursor-not-allowed"
                onClick={handleExportPoster}
                disabled={isExporting || queryResult.rows.length === 0}
                title="Export high-resolution telemetry poster"
              >
                {isExporting ? 'EXPORTING...' : '📸 POSTER (PNG)'}
              </button>
              <button
                type="button"
                data-testid="toggle-sql-editor-btn"
                aria-expanded={showSqlEditor}
                className={`toggle-sql-btn px-2.5 py-1 rounded-[2px] font-mono text-xs border transition-colors ${
                  showSqlEditor
                    ? 'bg-[#00D2FF]/20 text-[#00D2FF] border-[#00D2FF]/50 font-bold'
                    : 'bg-white/5 text-slate-300 border-white/10 hover:text-white hover:bg-white/10'
                }`}
                onClick={() => setShowSqlEditor((prev) => !prev)}
              >
                {showSqlEditor ? '</> Hide SQL' : '</> Show & Edit SQL'}
              </button>
              <button
                type="button"
                className={`view-toggle-btn px-2.5 py-1 rounded-[2px] font-mono text-xs border ${
                  activeViewMode === 'table'
                    ? 'active bg-white/15 text-white border-white/30 font-bold'
                    : 'bg-transparent text-[#8494AB] border-white/10 hover:text-white hover:bg-white/5'
                }`}
                onClick={() => {
                  manualViewOverrideRef.current = true;
                  setActiveViewMode('table');
                }}
              >
                TABLE
              </button>
              <button
                type="button"
                className={`view-toggle-btn px-2.5 py-1 rounded-[2px] font-mono text-xs border ${
                  activeViewMode === 'chart'
                    ? 'active bg-white/15 text-white border-white/30 font-bold'
                    : 'bg-transparent text-[#8494AB] border-white/10 hover:text-white hover:bg-white/5'
                }`}
                onClick={() => {
                  manualViewOverrideRef.current = true;
                  setActiveViewMode('chart');
                }}
              >
                BAR CHART
              </button>
            </div>
          </div>

          {/* Query Execution Error Alert (Always visible even when SQL Editor is collapsed) */}
          {errorMessage && (
            <div
              role="alert"
              className="mx-4 mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded border border-red-500/40 bg-red-500/10 p-3.5 font-mono text-xs text-red-300"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span aria-hidden="true">⚠️</span>
                <span className="break-words">{errorMessage}</span>
              </div>
              {lastRetryRef.current && (
                <button
                  type="button"
                  onClick={() => lastRetryRef.current?.()}
                  disabled={isLoading}
                  className="shrink-0 rounded border border-red-400/50 bg-red-500/20 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-white hover:bg-red-500/30 disabled:opacity-50"
                >
                  Retry Query
                </button>
              )}
            </div>
          )}

          {/* Plain-English KEY FINDING Card */}
          <div
            data-testid="historian-key-finding"
            className="mx-4 mt-4 rounded-md border border-white/10 bg-[#181D28] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 font-mono text-[10px] font-bold uppercase tracking-widest text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                <span>KEY FINDING</span>
              </div>
              <p className="text-sm font-semibold text-white leading-snug m-0">{narrative.headline}</p>
              <p className="text-xs text-[#94A3B8] leading-relaxed m-0">{narrative.detail}</p>
            </div>

            {queryResult.compareDrivers?.length === 2 && (
              <Link
                to={`/drivers/compare?d1=${encodeURIComponent(queryResult.compareDrivers[0])}&d2=${encodeURIComponent(queryResult.compareDrivers[1])}`}
                className="shrink-0 inline-flex items-center gap-1.5 rounded border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 font-mono text-xs font-bold text-cyan-300 hover:bg-cyan-500/20 whitespace-nowrap"
              >
                <span>⚔️ Full Head-to-Head</span>
                <span>→</span>
              </Link>
            )}
          </div>

          {/* Unrecognized Query Suggestion Banner */}
          {queryResult.status === 'unrecognized' && (
            <div className="unrecognized-banner p-4 mx-4 mt-4 rounded bg-amber-500/10 border border-amber-500/30 text-amber-200 flex flex-col gap-2 font-mono text-xs">
              <div className="unrecognized-title flex items-center gap-2">
                <span className="status-dot gold w-2 h-2 rounded-full bg-amber-400"></span>
                <strong>QUERY NOT UNDERSTOOD</strong>
              </div>
              <p className="unrecognized-explanation text-slate-300 leading-relaxed">{queryResult.explanation}</p>
              {queryResult.suggestions && queryResult.suggestions.length > 0 && (
                <div className="unrecognized-suggestions flex flex-col gap-1.5 mt-2">
                  <span className="suggestions-label font-mono text-[11px] text-[#8494AB]">SUGGESTED HISTORICAL QUERIES:</span>
                  <div className="suggestion-pills-row flex flex-wrap gap-2">
                    {queryResult.suggestions.map((sug) => (
                      <button
                        key={sug}
                        type="button"
                        className="suggestion-pill px-2.5 py-1 rounded-[2px] bg-white/[0.04] border border-white/10 text-slate-300 hover:text-white hover:border-[#00D2FF]/40 hover:bg-white/[0.08] transition-colors font-mono text-xs"
                        onClick={() => {
                          setNaturalInput(sug);
                          runNaturalQuery(sug);
                        }}
                      >
                        {sug}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Result Content */}
          <div className="results-content-box p-4">
            {activeViewMode === 'table' ? (
              <div className="results-table-wrapper overflow-x-auto max-h-[500px] border border-white/5 rounded">
                <table className="historian-table w-full border-collapse font-mono text-xs text-left">
                  <thead>
                    <tr className="border-b border-white/10 bg-white/[0.03] text-slate-400">
                      {queryResult.columns.map((col) => (
                        <th key={col.key} className="p-3 whitespace-nowrap">
                          {col.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {queryResult.rows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={Math.max(1, queryResult.columns.length)}
                          style={{ textAlign: 'center', padding: '2rem', color: '#6e7681' }}
                        >
                          {isLoading ? 'Executing query against SQLite-WASM...' : '0 rows returned.'}
                        </td>
                      </tr>
                    ) : (
                      queryResult.rows.map((row, rIdx) => (
                        <tr key={`row_${rIdx}`} className="border-b border-white/5 hover:bg-white/[0.02] transition-colors">
                          {queryResult.columns.map((col) => {
                            const val = row[col.key];
                            const isNumeric = typeof val === 'number';
                            return (
                              <td
                                key={col.key}
                                className={`p-3 ${isNumeric ? 'text-right font-bold text-white tabular-nums' : 'text-slate-300'}`}
                              >
                                {val !== undefined && val !== null ? String(val) : '—'}
                              </td>
                            );
                          })}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              /* Bar Chart Visualizer */
              <div className="results-chart-wrapper max-h-[500px] overflow-y-auto">
                {queryResult.rows.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '2rem', color: '#6e7681' }}>
                    {isLoading ? 'Executing query against SQLite-WASM...' : 'No data to chart.'}
                  </div>
                ) : (
                  <div className="bar-chart-container flex flex-col gap-2">
                    {queryResult.rows.map((row, rIdx) => {
                      const primaryCol = chartColumns.labelCol?.key || 'driver';
                      const numericCol = chartColumns.numericCol;
                      const label = String(row[primaryCol] ?? `Item #${rIdx + 1}`);
                      const val =
                        numericCol && typeof row[numericCol.key] === 'number' && Number.isFinite(row[numericCol.key] as number)
                          ? (row[numericCol.key] as number)
                          : 0;

                      const pct = Math.max(0, Math.min(100, Math.round((val / chartMaxVal) * 100)));

                      return (
                        <div key={`chart_bar_${rIdx}`} className="bar-chart-row flex items-center gap-3 py-1 font-mono text-xs">
                          <div className="bar-label-box w-36 sm:w-44 truncate text-right text-slate-300 font-mono text-xs shrink-0" title={label}>
                            {label}
                          </div>
                          <div className="bar-track flex-1 h-5 bg-white/5 rounded-[2px] overflow-hidden">
                            <div
                              className="bar-fill h-full transition-all duration-300 rounded-[2px]"
                              style={{
                                width: `${pct}%`,
                                backgroundColor:
                                  rIdx === 0 ? '#FFD700' : rIdx === 1 ? '#00D2FF' : '#00E701'
                              }}
                            ></div>
                          </div>
                          <div className="bar-value w-28 text-left text-slate-400 font-mono text-xs shrink-0">
                            {numericCol && typeof row[numericCol.key] === 'number'
                              ? `${val} ${numericCol.label}`
                              : label}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </section>
    </div>
  );
};
