import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { BrowserRouter, MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RaceHistorian, pickHistorianChartColumns } from './RaceHistorian';
import { sqlClient } from './sqlClient';
import { ExperienceModeProvider } from '../../contexts/ExperienceModeContext';
import type { HistorianQueryResult } from './types';

// Mock sqlClient for jsdom environment
vi.mock('./sqlClient', () => {
  return {
    sqlClient: {
      initDatabase: vi.fn().mockResolvedValue(undefined),
      getEntityIndex: vi.fn().mockResolvedValue({
        drivers: [
          { id: 'fernando-alonso', name: 'Fernando Alonso', surname: 'Alonso', aliases: ['alonso'] },
          { id: 'ayrton-senna', name: 'Ayrton Senna', surname: 'Senna', aliases: ['senna'] },
          { id: 'alain-prost', name: 'Alain Prost', surname: 'Prost', aliases: ['prost'] }
        ],
        constructors: [
          { id: 'ferrari', name: 'Ferrari', aliases: ['scuderia ferrari'] }
        ],
        circuits: [
          { id: 'monza', name: 'Monza', aliases: ['autodromo nazionale di monza'] }
        ]
      }),
      executeQuery: vi.fn().mockImplementation(async (sql: string, params?: (string | number)[]): Promise<HistorianQueryResult> => {
        if ((sql.includes('ayrton-senna') && sql.includes('alain-prost')) || (params?.includes('ayrton-senna') && params?.includes('alain-prost'))) {
          return {
            status: 'ok',
            queryTitle: '1988 Ayrton Senna vs Alain Prost (The 11-Best Rule)',
            explanation: 'Compares gross points vs official net points scored under the 1988 rule.',
            sql,
            params: [],
            source: 'sqlite_wasm',
            chartType: 'table',
            rowCount: 2,
            executionTimeMs: 4,
            columns: [
              { key: 'driver', label: 'DRIVER', type: 'string' },
              { key: 'official_net_points', label: 'OFFICIAL NET PTS', type: 'number' },
              { key: 'wins', label: 'WINS', type: 'number' }
            ],
            rows: [
              { driver: 'Ayrton Senna', official_net_points: 90, wins: 8 },
              { driver: 'Alain Prost', official_net_points: 87, wins: 7 }
            ]
          };
        }

        if (sql.includes('Fernando Alonso') || sql.includes('fernando-alonso') || sql.includes('Alonso') || params?.includes('fernando-alonso')) {
          return {
            status: 'ok',
            queryTitle: 'Fernando Alonso Profile',
            explanation: 'Driver career statistics for Fernando Alonso.',
            sql,
            params: ['fernando-alonso'],
            source: 'sqlite_wasm',
            chartType: 'table',
            rowCount: 1,
            executionTimeMs: 5,
            columns: [
              { key: 'driver', label: 'DRIVER', type: 'string' },
              { key: 'wins', label: 'WINS', type: 'number' }
            ],
            rows: [{ driver: 'Fernando Alonso', wins: 32 }]
          };
        }

        if (sql.includes('constructor')) {
          return {
            status: 'ok',
            queryTitle: 'Constructor Championship Leaders',
            explanation: 'Aggregates all title-winning constructors.',
            sql,
            params: [],
            source: 'sqlite_wasm',
            chartType: 'table',
            rowCount: 2,
            executionTimeMs: 4,
            columns: [
              { key: 'name', label: 'NAME', type: 'string' },
              { key: 'titles', label: 'TITLES', type: 'number' }
            ],
            rows: [
              { name: 'Ferrari', titles: 16 },
              { name: 'Williams', titles: 9 }
            ]
          };
        }

        return {
          status: 'ok',
          queryTitle: 'Top 10 All-Time Grand Prix Winners',
          explanation: 'Ranks all-time Grand Prix winners.',
          sql,
          params: [],
          source: 'sqlite_wasm',
          chartType: 'table',
          rowCount: 1,
          executionTimeMs: 3,
          columns: [
            { key: 'driver', label: 'DRIVER', type: 'string' },
            { key: 'wins', label: 'WINS', type: 'number' }
          ],
          rows: [{ driver: 'Lewis Hamilton', wins: 103 }]
        };
      })
    }
  };
});

const createTestQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: false
      }
    }
  });

const renderWithRouter = (ui: React.ReactElement) => {
  const queryClient = createTestQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <ExperienceModeProvider>
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          {ui}
        </BrowserRouter>
      </ExperienceModeProvider>
    </QueryClientProvider>
  );
};

const renderWithMemoryRouter = (ui: React.ReactElement, initialEntries: string[]) => {
  const queryClient = createTestQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <ExperienceModeProvider>
        <MemoryRouter
          initialEntries={initialEntries}
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          {ui}
        </MemoryRouter>
      </ExperienceModeProvider>
    </QueryClientProvider>
  );
};

describe('RaceHistorian Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('renders no-code historian first in Pro mode with SQL collapsed and KEY FINDING + exports visible', async () => {
    renderWithRouter(<RaceHistorian />);

    expect(screen.getByRole('heading', { level: 1, name: /F1 ARCHIVE HISTORIAN/i })).toBeInTheDocument();
    expect(screen.getByText(/SQLITE-WASM \(LOCAL\)/i)).toBeInTheDocument();
    expect(screen.getByText(/GUIDED QUESTION BUILDER \(NO SQL NEEDED\)/i)).toBeInTheDocument();
    expect(screen.getByTestId('historian-key-finding')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /EXPORT CSV/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /EXPORT JSON/i })).toBeInTheDocument();

    // SQL Editor is hidden by default in Learn/Pro mode
    expect(screen.queryByText(/LIVE SQL EDITOR/i)).not.toBeInTheDocument();

    // Clicking Show & Edit SQL expands the SQL Inspector and reveals COPY SQL
    fireEvent.click(screen.getByTestId('toggle-sql-editor-btn'));
    expect(screen.getByText(/LIVE SQL EDITOR/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /COPY SQL/i })).toBeInTheDocument();

    await waitFor(() => {
      expect(sqlClient.executeQuery).toHaveBeenCalled();
    });
  });

  it('auto-opens the LIVE SQL EDITOR when Experience Mode is Developer', async () => {
    window.localStorage.setItem('f1_archive_experience_mode', 'developer');
    renderWithRouter(<RaceHistorian />);

    expect(await screen.findByText(/LIVE SQL EDITOR/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /COPY SQL/i })).toBeInTheDocument();
  });

  it('allows selecting an analytical preset and changing Guided Question Builder filters', async () => {
    renderWithRouter(<RaceHistorian />);

    const constructorChip = await screen.findByRole('button', { name: /Constructors Champions/i });
    fireEvent.click(constructorChip);

    await waitFor(() => {
      expect(screen.getAllByText(/Ferrari/i).length).toBeGreaterThan(0);
    });

    fireEvent.change(screen.getByLabelText(/QUESTION TYPE/i), {
      target: { value: 'most_poles' },
    });
    await waitFor(() => {
      expect(sqlClient.executeQuery).toHaveBeenCalled();
    });
  });

  it('supports natural language search and head-to-head comparison action', async () => {
    renderWithRouter(<RaceHistorian />);

    const searchInput = screen.getByLabelText(/Natural language Formula 1 query/i);
    fireEvent.change(searchInput, { target: { value: 'Tell me about Fernando Alonso' } });

    const submitBtn = screen.getByRole('button', { name: /Ask Historian/i });
    await waitFor(() => {
      expect(submitBtn).toBeEnabled();
    });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getAllByText(/Alonso/i).length).toBeGreaterThan(0);
    });

    // Multi-driver head-to-head query should expose the deep comparison link
    fireEvent.change(searchInput, { target: { value: '1988 Senna vs Prost title battle' } });
    fireEvent.click(submitBtn);

    expect(await screen.findByRole('link', { name: /Full Head-to-Head/i })).toHaveAttribute(
      'href',
      '/drivers/compare?d1=ayrton-senna&d2=alain-prost'
    );
  });

  it('toggles between Table view and Bar Chart view', () => {
    renderWithRouter(<RaceHistorian />);

    const barChartBtn = screen.getByRole('button', { name: /^BAR CHART$/i });
    fireEvent.click(barChartBtn);
    expect(barChartBtn).toHaveClass('active');

    const tableBtn = screen.getByRole('button', { name: /^TABLE$/i });
    fireEvent.click(tableBtn);
    expect(tableBtn).toHaveClass('active');
  });

  it('hydrates ?q= URL parameter on mount instead of running Preset 0', async () => {
    renderWithMemoryRouter(<RaceHistorian />, ['/historian?q=Tell%20me%20about%20Fernando%20Alonso']);

    expect(await screen.findByText(/Fernando Alonso Career Overview/i)).toBeInTheDocument();
    expect(sqlClient.executeQuery).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sqlClient.executeQuery).mock.calls[0]?.[1]).toEqual(['fernando-alonso']);
    expect(
      screen.getByRole('button', { name: 'Top 10 All-Time Grand Prix Winners' })
    ).not.toHaveClass('selected');
  });

  it('renders a prominent error banner and retry button outside the collapsed SQL pane when query execution fails', async () => {
    vi.mocked(sqlClient.executeQuery).mockRejectedValueOnce(new Error('SQLite syntax error near FROM'));

    renderWithMemoryRouter(<RaceHistorian />, ['/historian']);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/SQLite syntax error near FROM/i);
    expect(screen.queryByText(/LIVE SQL EDITOR/i)).not.toBeInTheDocument();

    const retryBtn = screen.getByRole('button', { name: /Retry Query/i });
    fireEvent.click(retryBtn);
    await waitFor(() => {
      expect(sqlClient.executeQuery).toHaveBeenCalledTimes(2);
    });
  });

  it('renders only a single export bar even when the SQL editor is expanded', async () => {
    window.localStorage.setItem('f1_archive_experience_mode', 'developer');
    renderWithMemoryRouter(<RaceHistorian />, ['/historian']);

    expect(await screen.findByText(/LIVE SQL EDITOR/i)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /EXPORT CSV/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /EXPORT JSON/i })).toHaveLength(1);
  });

  it('keeps the results table visible by default when bar-chart presets or VQB queries resolve', async () => {
    const { container } = renderWithRouter(<RaceHistorian />);

    await waitFor(() => {
      expect(container.querySelector('.historian-table')).toHaveTextContent('Lewis Hamilton');
    });

    fireEvent.change(screen.getByLabelText(/QUESTION TYPE/i), {
      target: { value: 'most_poles' },
    });

    await waitFor(() => {
      expect(container.querySelector('.historian-table')).toBeInTheDocument();
      expect(container.querySelector('.historian-table')).toHaveTextContent('Lewis Hamilton');
    });
    expect(container.querySelector('.results-chart-wrapper')).not.toBeInTheDocument();
  });

  it('skips ordinal and year columns when picking chart label and metric columns', () => {
    const picked = pickHistorianChartColumns([
      { key: 'position', label: 'POS', type: 'number' },
      { key: 'year', label: 'YEAR', type: 'number' },
      { key: 'driver', label: 'DRIVER', type: 'string' },
      { key: 'points', label: 'POINTS', type: 'number' },
    ]);
    expect(picked.labelCol?.key).toBe('driver');
    expect(picked.numericCol?.key).toBe('points');
  });
});
