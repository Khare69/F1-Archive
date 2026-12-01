import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UserPreferencesProvider } from '../../../contexts/UserPreferencesContext';
import {
  buildSpeedChartOptions,
  convertSpeedValue,
  KMH_TO_MPH,
} from '../uplotTelemetryConfig';
import { TelemetryTraceChart } from '../components/TelemetryTraceChart';
import { LiveTelemetryGauges } from '../components/LiveTelemetryGauges';
import { TelemetryHub } from '../TelemetryHub';
import * as circuitGeometryClient from '../../circuits/circuitGeometryClient';
import type { TelemetryShowdown } from '../../../types/telemetry';

const mockShowdown: TelemetryShowdown = {
  slug: 'silverstone-2024-ham-vs-ver',
  title: 'Silverstone 2024: Hamilton vs Verstappen',
  subtitle: 'British GP Benchmark',
  year: 2024,
  session: 'Race',
  circuitId: 'silverstone',
  circuitName: 'Silverstone Circuit',
  lapDistanceMeters: 5891,
  provenance: 'historical_verified',
  feedAvailability: 'full',
  sectorBoundaries: [0.33, 0.66, 1.0],
  miniSectors25: Array.from({ length: 25 }, (_, i) => ({
    index: i,
    startDistanceFraction: i / 25,
    endDistanceFraction: (i + 1) / 25,
    fasterDriver: i % 2 === 0 ? ('A' as const) : ('B' as const),
    deltaSeconds: i % 2 === 0 ? -0.02 : 0.015,
    speedDeltaKmh: 2.1,
  })),
  driverA: {
    driverId: 'lewis-hamilton',
    driverCode: 'HAM',
    driverName: 'Lewis Hamilton',
    teamId: 'mercedes',
    teamName: 'Mercedes',
    teamColor: '#00D2BE',
    secondaryColor: '#FFFFFF',
    lapTime: '1:28.489',
    lapTimeSeconds: 88.489,
    sector1Time: 28.1,
    sector2Time: 35.2,
    sector3Time: 25.189,
    topSpeed: 320,
    avgSpeed: 239.5,
    samples: [
      { distanceFraction: 0.0, distanceMeters: 0, elapsedTime: 0.0, speed: 300, throttle: 100, brake: 0, gear: 8, drs: true },
      { distanceFraction: 0.5, distanceMeters: 2945, elapsedTime: 44.0, speed: 160, throttle: 50, brake: 40, gear: 4, drs: false },
      { distanceFraction: 1.0, distanceMeters: 5891, elapsedTime: 88.489, speed: 290, throttle: 100, brake: 0, gear: 7, drs: false },
    ],
  },
  driverB: {
    driverId: 'max-verstappen',
    driverCode: 'VER',
    driverName: 'Max Verstappen',
    teamId: 'red-bull',
    teamName: 'Red Bull',
    teamColor: '#3671C6',
    secondaryColor: '#FFD700',
    lapTime: '1:28.742',
    lapTimeSeconds: 88.742,
    sector1Time: 28.2,
    sector2Time: 35.4,
    sector3Time: 25.142,
    topSpeed: 318,
    avgSpeed: 238.8,
    samples: [
      { distanceFraction: 0.0, distanceMeters: 0, elapsedTime: 0.0, speed: 298, throttle: 100, brake: 0, gear: 8, drs: true },
      { distanceFraction: 0.5, distanceMeters: 2945, elapsedTime: 44.3, speed: 155, throttle: 45, brake: 45, gear: 4, drs: false },
      { distanceFraction: 1.0, distanceMeters: 5891, elapsedTime: 88.742, speed: 288, throttle: 100, brake: 0, gear: 7, drs: false },
    ],
  },
};

function renderWithProviders(ui: React.ReactElement, initialUrl = '/telemetry') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const search = initialUrl.includes('?') ? initialUrl.slice(initialUrl.indexOf('?')) : '';
  return render(
    <QueryClientProvider client={queryClient}>
      <UserPreferencesProvider>
        <MemoryRouter
          initialEntries={[initialUrl]}
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <NuqsTestingAdapter searchParams={search} hasMemory>
            {ui}
          </NuqsTestingAdapter>
        </MemoryRouter>
      </UserPreferencesProvider>
    </QueryClientProvider>
  );
}

describe('Telemetry Customizer & Visualization Fixes', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('converts speed accurately between km/h and mph and configures custom uPlot options', () => {
    expect(convertSpeedValue(300, 'kmh')).toBe(300);
    expect(convertSpeedValue(300, 'mph')).toBeCloseTo(300 * KMH_TO_MPH, 1);

    const mphOpts = buildSpeedChartOptions(mockShowdown, () => 0.25, {
      speedUnit: 'mph',
      showCorners: false,
      colorA: '#FF00AA',
      colorB: '#11CC44',
    });

    expect(mphOpts.title).toBe('SPEED (MPH)');
    expect(mphOpts.series?.[1]?.stroke).toBe('#FF00AA');
    expect(mphOpts.series?.[2]?.stroke).toBe('#11CC44');
  });

  it('updates LiveTelemetryGauges speed and unit label when switched to mph', () => {
    const { rerender } = render(
      <LiveTelemetryGauges showdown={mockShowdown} currentTime={0} speedUnit="kmh" />
    );
    expect(screen.getByTestId('gauge-speed-a').textContent).toBe('300');
    expect(screen.getAllByText('KM/H').length).toBe(2);

    rerender(<LiveTelemetryGauges showdown={mockShowdown} currentTime={0} speedUnit="mph" />);
    expect(screen.getByTestId('gauge-speed-a').textContent).toBe(String(Math.round(300 * KMH_TO_MPH)));
    expect(screen.getAllByText('MPH').length).toBe(2);
  });

  it('toggles visible telemetry channels in TelemetryTraceChart cleanly', () => {
    const { rerender } = render(
      <TelemetryTraceChart
        showdown={mockShowdown}
        currentTime={10}
        duration={88.489}
        onSeek={vi.fn()}
        speedUnit="mph"
        visibleChannels={{ speed: true, delta: true, pedals: true, gear: true }}
      />
    );

    expect(screen.getByRole('img', { name: /Speed Telemetry Trace/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Gear Shift Telemetry/i })).toBeInTheDocument();

    rerender(
      <TelemetryTraceChart
        showdown={mockShowdown}
        currentTime={10}
        duration={88.489}
        onSeek={vi.fn()}
        speedUnit="mph"
        visibleChannels={{ speed: true, delta: false, pedals: false, gear: false }}
      />
    );

    expect(screen.getByRole('img', { name: /Speed Telemetry Trace/i })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /Lap Time Delta Telemetry/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /Gear Shift Telemetry/i })).not.toBeInTheDocument();
  });

  it('wires useCircuitGeometry with showdown circuitId and updates camera/overlay/units controls in TelemetryHub', async () => {
    const geoSpy = vi.spyOn(circuitGeometryClient, 'useCircuitGeometry');

    renderWithProviders(
      <Routes>
        <Route path="/telemetry" element={<TelemetryHub />} />
      </Routes>,
      '/telemetry'
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Chase A$/i })).toBeInTheDocument();
    });

    expect(geoSpy).toHaveBeenCalledWith('silverstone');

    fireEvent.click(screen.getByRole('button', { name: /^Chase A$/i }));
    expect(screen.getByRole('button', { name: /^Chase A$/i })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: /^Dominance$/i }));
    expect(screen.getByRole('button', { name: /^Dominance$/i })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: /^mph$/i }));
    expect(screen.getByRole('button', { name: /^mph$/i })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: /^Playback speed 4x$/i }));
    expect(screen.getByRole('button', { name: /^Playback speed 4x$/i })).toBeInTheDocument();
  });
});
