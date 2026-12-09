import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/mocks/server';
import {
  fetchDriverPortraitsMap,
  resolvePortraitFromMap,
  useDriverPortrait,
  type DriverPortraitsMap,
} from '../driverPortraitClient';
import { ensureArchiveDataLoaded, resetArchiveStore } from '../../data/dataService';

function createWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);
}

describe('driverPortraitClient', () => {
  beforeEach(() => {
    resetArchiveStore();
  });

  it('filters out non-HTTPS, SVG, thumb.wikimedia.org, and utm_source portrait URLs', async () => {
    server.use(
      http.get('*/data/index/driver-portraits.json', () =>
        HttpResponse.json({
          valid: {
            url: 'https://upload.wikimedia.org/wikipedia/commons/a/a0/Driver.jpg',
            sourceUrl: 'https://en.wikipedia.org/wiki/Driver',
            license: 'CC-BY-SA',
          },
          httpOnly: {
            url: 'http://upload.wikimedia.org/insecure.jpg',
            sourceUrl: 'https://en.wikipedia.org/wiki/Bad',
            license: 'CC-BY-SA',
          },
          svgIcon: {
            url: 'https://upload.wikimedia.org/wikipedia/commons/flag.svg',
            sourceUrl: 'https://en.wikipedia.org/wiki/Svg',
            license: 'CC-BY-SA',
          },
          thumbUrl: {
            url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb.jpg',
            sourceUrl: 'https://en.wikipedia.org/wiki/Thumb',
            license: 'CC-BY-SA',
          },
          tracked: {
            url: 'https://upload.wikimedia.org/wikipedia/commons/d.jpg?utm_source=test',
            sourceUrl: 'https://en.wikipedia.org/wiki/Tracked',
            license: 'CC-BY-SA',
          },
        })
      )
    );

    const map = await fetchDriverPortraitsMap();
    expect(Object.keys(map)).toEqual(['valid']);
  });

  it('returns empty map when driver-portraits.json returns HTTP 404', async () => {
    server.use(
      http.get('*/data/index/driver-portraits.json', () => new HttpResponse(null, { status: 404 }))
    );
    const map = await fetchDriverPortraitsMap();
    expect(map).toEqual({});
  });

  it('resolves portrait entries directly by ID, code, or via dataService driver lookup', async () => {
    await ensureArchiveDataLoaded();

    const map: DriverPortraitsMap = {
      'max-verstappen': {
        url: 'https://upload.wikimedia.org/wikipedia/commons/v/ver.jpg',
        sourceUrl: 'https://en.wikipedia.org/wiki/Max_Verstappen',
        license: 'CC-BY-SA',
      },
      HAM: {
        url: 'https://upload.wikimedia.org/wikipedia/commons/h/ham.jpg',
        sourceUrl: 'https://en.wikipedia.org/wiki/Lewis_Hamilton',
        license: 'CC-BY-SA',
      },
    };

    expect(resolvePortraitFromMap(undefined, { driverId: 'VER' })).toBeNull();
    expect(resolvePortraitFromMap(map, { driverId: 'max-verstappen' })?.url).toContain('ver.jpg');
    expect(resolvePortraitFromMap(map, { driverCode: 'HAM' })?.url).toContain('ham.jpg');
    expect(resolvePortraitFromMap(map, { driverCode: 'VER' })?.url).toContain('ver.jpg');
  });

  it('resolves portrait via useDriverPortrait hook with lazy driver index hydration', async () => {
    const wrapper = createWrapper();
    const { result } = renderHook(
      () =>
        useDriverPortrait({
          driverId: 'VER',
          driverName: 'Max Verstappen',
          driverCode: 'VER',
        }),
      { wrapper }
    );

    await waitFor(() => {
      expect(result.current).not.toBeNull();
    });
    expect(result.current?.url).toContain('https://');
  });
});
