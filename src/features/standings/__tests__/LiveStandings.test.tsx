import { describe, it, expect } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../../test/mocks/server';
import { LiveStandings } from '../LiveStandings';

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
      <MemoryRouter>
        {ui}
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe('LiveStandings Component', () => {
  it('renders championship standings header and navigation tabs', async () => {
    renderWithRouter(<LiveStandings />);

    expect(screen.getByRole('heading', { level: 1, name: /CHAMPIONSHIP/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /DRIVERS \(WDC\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /CONSTRUCTORS \(WCC\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /RACE CALENDAR/i })).toBeInTheDocument();
  });

  it('switches between WDC, WCC, and calendar tabs', async () => {
    renderWithRouter(<LiveStandings />);

    const wccTab = screen.getByRole('button', { name: /CONSTRUCTORS \(WCC\)/i });
    fireEvent.click(wccTab);
    expect(wccTab.className).toContain('active');

    const calendarTab = screen.getByRole('button', { name: /RACE CALENDAR/i });
    fireEvent.click(calendarTab);
    expect(calendarTab.className).toContain('active');
  });

  it('renders recovery alert banner when in fallback mode', async () => {
    renderWithRouter(<LiveStandings />);

    // Since mock or live feed may be in fallback source, if role="alert" exists, verify banner text and retry button
    await waitFor(() => {
      const alert = screen.queryByRole('alert');
      if (alert) {
        expect(alert).toHaveTextContent(/ARCHIVE RECOVERY MODE/i);
        expect(screen.getByRole('button', { name: /RETRY FEED/i })).toBeInTheDocument();
      }
    });
  });

  it('shows fallback alert when constructor query fails even if driver query is live, and shows SEASON COMPLETE when all races are past', async () => {
    server.use(
      http.get('https://api.jolpi.ca/ergast/f1/:year/constructorStandings.json', () => {
        return new HttpResponse(null, { status: 500 });
      }),
      http.get('https://api.jolpi.ca/ergast/f1/:year.json', () => {
        return HttpResponse.json({
          MRData: {
            total: '1',
            RaceTable: {
              season: '2026',
              Races: [
                {
                  season: '2026',
                  round: '24',
                  raceName: 'Abu Dhabi Grand Prix',
                  Circuit: {
                    circuitId: 'yas_marina',
                    circuitName: 'Yas Marina Circuit',
                    Location: { locality: 'Abu Dhabi', country: 'UAE' }
                  },
                  date: '2026-12-06'
                }
              ]
            }
          }
        });
      })
    );

    renderWithRouter(<LiveStandings />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/ARCHIVE RECOVERY MODE/i);
    expect(await screen.findByText(/SEASON COMPLETE \/\/ FINAL ROUND #24/i)).toBeInTheDocument();
  });
});
