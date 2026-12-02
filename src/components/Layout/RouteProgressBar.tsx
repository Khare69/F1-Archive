import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';

const pendingListeners = new Set<(active: boolean) => void>();
let pendingSuspenseCount = 0;

export function notifySuspensePending(delta: 1 | -1): void {
  pendingSuspenseCount = Math.max(0, pendingSuspenseCount + delta);
  const active = pendingSuspenseCount > 0;
  pendingListeners.forEach((cb) => cb(active));
}

export const RouteProgressBar: React.FC = () => {
  const location = useLocation();
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);
  const timerRef = useRef<number | null>(null);
  const isFirstRender = useRef(true);

  const clearTimers = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const startBar = () => {
    clearTimers();
    setVisible(true);
    setProgress(35);
    timerRef.current = window.setTimeout(() => {
      setProgress(78);
    }, 80);
  };

  const finishBar = () => {
    clearTimers();
    setVisible(true);
    setProgress(100);
    timerRef.current = window.setTimeout(() => {
      setVisible(false);
      setProgress(0);
    }, 220);
  };

  // Trigger immediate progress bar feedback when clicking internal navigation links
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest('a');
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (!href || !href.startsWith('/') || anchor.target === '_blank') return;

      const currentUrl = `${window.location.pathname}${window.location.search}`;
      if (href !== currentUrl) {
        startBar();
      }
    };

    const handleSuspense = (active: boolean) => {
      if (active) {
        startBar();
      } else {
        finishBar();
      }
    };

    pendingListeners.add(handleSuspense);
    document.addEventListener('click', handleClick, true);
    return () => {
      pendingListeners.delete(handleSuspense);
      document.removeEventListener('click', handleClick, true);
      clearTimers();
    };
  }, []);

  // Complete progress bar once React commits the new route
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    if (pendingSuspenseCount === 0) {
      finishBar();
    }
  }, [location.pathname, location.search]);

  if (!visible && progress === 0) return null;

  return (
    <div
      aria-hidden="true"
      data-testid="route-progress-bar"
      className="pointer-events-none fixed top-0 left-0 right-0 z-[110] h-[2px] bg-transparent overflow-hidden"
    >
      <div
        className="h-full bg-[#E10600] shadow-[0_0_8px_rgba(225,6,0,0.8)] transition-[width,opacity] duration-200 ease-out"
        style={{
          width: `${progress}%`,
          opacity: visible ? 1 : 0,
        }}
      />
    </div>
  );
};
