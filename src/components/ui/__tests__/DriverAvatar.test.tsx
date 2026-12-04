import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DriverAvatar } from '../DriverAvatar';
import * as portraitClient from '../../../services/driverPortraitClient';

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe('DriverAvatar', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders Wikimedia Commons portrait with object-top and referrerPolicy=no-referrer when available', () => {
    vi.spyOn(portraitClient, 'useDriverPortrait').mockReturnValue({
      url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a0/Hamilton.jpg/320px-Hamilton.jpg',
      sourceUrl: 'https://en.wikipedia.org/wiki/Lewis_Hamilton',
      license: 'CC-BY-SA',
    });

    const { container } = renderWithQuery(
      <DriverAvatar
        driverId="HAM"
        driverName="Lewis Hamilton"
        driverCode="HAM"
        teamColor="#E8002D"
        size="xl"
      />
    );

    // SVG helmet stays rendered immediately underneath before image finishes loading
    expect(container.querySelector('.driver-helmet-avatar-svg')).toBeInTheDocument();
    const img = screen.getByRole('img', { name: 'Lewis Hamilton' }) as HTMLImageElement;
    expect(img).toBeInTheDocument();
    expect(img.src).toContain('320px-Hamilton.jpg');
    expect(img.className).toContain('object-cover');
    expect(img.className).toContain('object-top');
    expect(img.className).toContain('opacity-0');
    expect(img.getAttribute('referrerpolicy') ?? img.referrerPolicy).toBe('no-referrer');

    fireEvent.load(img);
    expect(img.className).toContain('opacity-100');
  });

  it('falls back seamlessly to SVG helmet avatar when image onError fires', () => {
    vi.spyOn(portraitClient, 'useDriverPortrait').mockReturnValue({
      url: 'https://upload.wikimedia.org/wikipedia/commons/broken.jpg',
      sourceUrl: 'https://en.wikipedia.org/wiki/Max_Verstappen',
      license: 'CC-BY-SA',
    });

    const { container } = renderWithQuery(
      <DriverAvatar
        driverId="VER"
        driverName="Max Verstappen"
        driverCode="VER"
        teamColor="#3671C6"
        size="lg"
      />
    );

    const img = container.querySelector('img') as HTMLImageElement;
    expect(img).not.toBeNull();
    fireEvent.error(img);

    expect(container.querySelector('img')).not.toBeInTheDocument();
    expect(container.querySelector('.driver-helmet-avatar-svg')).toBeInTheDocument();
  });

  it('renders SVG helmet avatar fallback directly when portrait entry is null', () => {
    vi.spyOn(portraitClient, 'useDriverPortrait').mockReturnValue(null);

    const { container } = renderWithQuery(
      <DriverAvatar
        driverId="obscure-driver"
        driverName="Obscure Pilot"
        driverCode="OBS"
        teamColor="#00D2FF"
        size="sm"
      />
    );

    expect(container.querySelector('img')).not.toBeInTheDocument();
    expect(container.querySelector('.driver-helmet-avatar-svg')).toBeInTheDocument();
  });
});
