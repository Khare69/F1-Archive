import { describe, it, expect } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DriversArchive } from '../DriversArchive';

const createTestQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: false
      }
    }
  });

const renderWithRouter = (ui: React.ReactElement, initialEntries = ['/drivers']) => {
  const queryClient = createTestQueryClient();
  const initialUrl = initialEntries[0] || '/';
  const search = initialUrl.includes('?') ? initialUrl.slice(initialUrl.indexOf('?')) : '';
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={initialEntries}>
        <NuqsTestingAdapter searchParams={search} hasMemory>
          <Routes>
            <Route path="/drivers/:driverId?" element={ui} />
          </Routes>
        </NuqsTestingAdapter>
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe('DriversArchive Component', () => {
  it('renders drivers archive roster and category filters, defaulting to top-winning driver', () => {
    renderWithRouter(<DriversArchive />);

    expect(screen.getAllByText(/DRIVERS/i).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /ACTIVE 2026/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /CHAMPIONS/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ALL PILOTS/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: /Lewis Hamilton/i })).toBeInTheDocument();
    expect(document.title).not.toContain('(null)');
  });

  it('guards null driver code so (null) never appears in document title', () => {
    renderWithRouter(<DriversArchive />, ['/drivers/adderly-fong']);

    expect(screen.getByRole('heading', { level: 1, name: /Adderly Fong/i })).toBeInTheDocument();
    expect(document.title).toContain('Adderly Fong');
    expect(document.title).not.toContain('(null)');
  });

  it('filters drivers via category switcher including Active 2026 grid', () => {
    renderWithRouter(<DriversArchive />);

    const activeTab = screen.getByRole('button', { name: /ACTIVE 2026/i });
    fireEvent.click(activeTab);
    expect(activeTab.className).toContain('active');
    expect(screen.queryByText(/No matching drivers found/i)).not.toBeInTheDocument();

    const championsTab = screen.getByRole('button', { name: /CHAMPIONS/i });
    fireEvent.click(championsTab);
    expect(championsTab.className).toContain('active');
  });

  it('filters drivers list by search query', () => {
    renderWithRouter(<DriversArchive />);

    const searchInput = screen.getByPlaceholderText(/Search pilot/i);
    fireEvent.change(searchInput, { target: { value: 'Senna' } });

    expect(searchInput).toHaveValue('Senna');
  });
});
