import { useEffect, useRef, useState } from 'react';

/**
 * StrictMode-safe resource lifecycle hook for Three.js / WebGL objects.
 * Allocates inside `useEffect` (never during render) so React 18 StrictMode's
 * discarded render pass cannot leak GPU buffers, and deterministically disposes
 * on dependency changes or unmount.
 */
export function useDisposableResource<T>(
  factory: () => T,
  dispose: (value: T) => void,
  deps: readonly unknown[]
): T | null {
  const [resource, setResource] = useState<T | null>(null);
  const factoryRef = useRef(factory);
  const disposeRef = useRef(dispose);
  factoryRef.current = factory;
  disposeRef.current = dispose;

  useEffect(() => {
    const created = factoryRef.current();
    setResource(created);

    return () => {
      disposeRef.current(created);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return resource;
}
