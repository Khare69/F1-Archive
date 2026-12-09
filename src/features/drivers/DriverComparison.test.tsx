import { describe, it, expect } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DriverComparison } from './DriverComparison';

const createTestQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: false
      }
    }
  });

const renderWithRouter = (ui: React.ReactElement, initialEntries = ['/drivers/compare']) => {
  const queryClient = createTestQueryClient();
  const initialUrl = initialEntries[0] || '/';
  const search = initialUrl.includes('?') ? initialUrl.slice(initialUrl.indexOf('?')) : '';
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={initialEntries} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <NuqsTestingAdapter searchParams={search} hasMemory>
          {ui}
        </NuqsTestingAdapter>
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe('DriverComparison Component', () => {
  it('renders head-to-head comparison title and driver selectors', async () => {
    renderWithRouter(<DriverComparison />);

    expect(await screen.findByRole('heading', { level: 1, name: /HEAD-TO-HEAD/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/PRIMARY PILOT/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/OPPONENT PILOT/i)).toBeInTheDocument();
  });

  it('allows changing compared drivers and updates telemetry metrics', async () => {
    renderWithRouter(<DriverComparison />);

    const driverASelect = await screen.findByLabelText(/PRIMARY PILOT/i);
    fireEvent.change(driverASelect, { target: { value: 'HAM' } });

    const driverBSelect = screen.getByLabelText(/OPPONENT PILOT/i);
    fireEvent.change(driverBSelect, { target: { value: 'VER' } });

    await waitFor(() => {
      expect(screen.getAllByText(/Lewis Hamilton/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/Max Verstappen/i).length).toBeGreaterThan(0);
    });
  });

  it('toggles between raw and era-normalized mode', async () => {
    renderWithRouter(<DriverComparison />);

    const normalizedBtn = await screen.findByRole('button', { name: /Era-Normalized/i });
    fireEvent.click(normalizedBtn);

    expect(screen.getByText(/ERA-NORMALIZED CAREER TELEMETRY MATRIX/i)).toBeInTheDocument();

    const rawBtn = screen.getByRole('button', { name: /Raw Totals/i });
    fireEvent.click(rawBtn);

    expect(screen.getByText(/RAW CAREER TELEMETRY MATRIX/i)).toBeInTheDocument();
  });

  it('swaps drivers when swap button is clicked', async () => {
    renderWithRouter(<DriverComparison />);

    const swapBtn = await screen.findByLabelText(/Swap Drivers/i);
    fireEvent.click(swapBtn);

    await waitFor(() => {
      const driverASelect = screen.getByLabelText(/PRIMARY PILOT/i) as HTMLSelectElement;
      const driverBSelect = screen.getByLabelText(/OPPONENT PILOT/i) as HTMLSelectElement;

      // Originally VER (A) and HAM (B), after swap HAM should be A and VER should be B
      expect(driverASelect.value).toBe('HAM');
      expect(driverBSelect.value).toBe('VER');
    });
  });

  it('keeps initial dropdown options streamlined and filters full roster via search input', async () => {
    renderWithRouter(<DriverComparison />);

    const driverASelect = (await screen.findByLabelText(/PRIMARY PILOT/i)) as HTMLSelectElement;
    expect(driverASelect.options.length).toBeLessThan(150);

    const filterInput = screen.getByLabelText(/Filter dropdown pilots/i);
    fireEvent.change(filterInput, { target: { value: 'Massa' } });

    await waitFor(() => {
      const optionTexts = Array.from(driverASelect.options).map((o) => o.text);
      expect(optionTexts.some((t) => /Felipe Massa/i.test(t))).toBe(true);
      expect(optionTexts.some((t) => /Max Verstappen/i.test(t))).toBe(true);
    });
  });

  it('supports legacy ?a= and ?b= query params without shadowing by defaults', async () => {
    renderWithRouter(<DriverComparison />, ['/drivers/compare?a=SEN&b=PRO']);

    await waitFor(() => {
      const driverASelect = screen.getByLabelText(/PRIMARY PILOT/i) as HTMLSelectElement;
      const driverBSelect = screen.getByLabelText(/OPPONENT PILOT/i) as HTMLSelectElement;
      expect(driverASelect.value).toBe('SEN');
      expect(driverBSelect.value).toBe('PRO');
    });
  });
});
