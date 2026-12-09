import { describe, it, expect, vi } from 'vitest';
import React, { StrictMode } from 'react';
import { render } from '@testing-library/react';
import { useDisposableResource } from '../useDisposableResource';

describe('useDisposableResource', () => {
  it('recreates cleanly under React StrictMode and disposes synchronously on real unmount', () => {
    const created: Array<{ id: number; disposed: boolean }> = [];
    const disposeSpy = vi.fn((res: { id: number; disposed: boolean }) => {
      res.disposed = true;
    });
    let latestObserved: { id: number; disposed: boolean } | null = null;
    let nextId = 1;

    const Probe: React.FC<{ dep: string }> = ({ dep }) => {
      const resource = useDisposableResource(
        () => {
          const obj = { id: nextId++, disposed: false };
          created.push(obj);
          return obj;
        },
        disposeSpy,
        [dep]
      );
      latestObserved = resource;
      return <div data-testid="probe">{resource ? resource.id : 'pending'}</div>;
    };

    const { unmount } = render(
      <StrictMode>
        <Probe dep="a" />
      </StrictMode>
    );

    // After StrictMode double-invocation settles, active resource must NOT be disposed
    expect(latestObserved).not.toBeNull();
    expect(latestObserved!.disposed).toBe(false);
    // StrictMode's first simulated-unmount resource must have been disposed cleanly
    expect(created.length).toBe(2);
    expect(created[0].disposed).toBe(true);

    // Real unmount must synchronously dispose the active resource (zero leaks)
    unmount();
    expect(latestObserved!.disposed).toBe(true);
    expect(created.every((c) => c.disposed)).toBe(true);
  });
});
