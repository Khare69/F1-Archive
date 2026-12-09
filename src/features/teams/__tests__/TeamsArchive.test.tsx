import { describe, it, expect } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TeamsArchive } from '../TeamsArchive';

const createTestQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: false
      }
    }
  });

const renderWithRouter = (ui: React.ReactElement, initialEntries = ['/teams/ferrari']) => {
  const queryClient = createTestQueryClient();
  const initialUrl = initialEntries[0] || '/';
  const search = initialUrl.includes('?') ? initialUrl.slice(initialUrl.indexOf('?')) : '';
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={initialEntries}>
        <NuqsTestingAdapter searchParams={search} hasMemory>
          <Routes>
            <Route path="/teams/:teamId?" element={ui} />
          </Routes>
        </NuqsTestingAdapter>
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe('TeamsArchive Component', () => {
  it('renders constructors archive header and category filters', async () => {
    renderWithRouter(<TeamsArchive />);

    expect(await screen.findByRole('button', { name: /ACTIVE 2026/i })).toBeInTheDocument();
    expect(screen.getAllByText(/CONSTRUCTORS/i).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /HISTORIC/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^ALL$/i })).toBeInTheDocument();
  });

  it('switches between active and historic grid filters', async () => {
    renderWithRouter(<TeamsArchive />);

    const historicBtn = await screen.findByRole('button', { name: /HISTORIC/i });
    fireEvent.click(historicBtn);

    expect(historicBtn.className).toContain('active');
  });

  it('displays 2026 Regulation Spec and specs2026 for active 2026 Ferrari without SF-24', async () => {
    renderWithRouter(<TeamsArchive />);

    expect(await screen.findByText(/TECHNICAL SPECIFICATIONS/i)).toBeInTheDocument();
    expect(screen.getByText(/WORLD CHAMPIONSHIPS/i)).toBeInTheDocument();
    expect(screen.getAllByText(/2026 Regulation Spec/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/768 kg/i)).toBeInTheDocument();
    expect(screen.queryByText(/SF-24/i)).not.toBeInTheDocument();
  });
});
