import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useExperienceMode } from '../contexts/ExperienceModeContext';

export interface UseGlobalShortcutsOptions {
  onToggleSearch: () => void;
  onOpenShortcuts: () => void;
  isModalOpen?: boolean;
  isSearchOpen?: boolean;
  isOtherModalOpen?: boolean;
}

function hasAnyDialogOpen(): boolean {
  if (typeof document === 'undefined') return false;
  return (
    document.querySelector('[role="dialog"], [data-testid="inspect-query-drawer"]') !== null
  );
}

function hasOtherDialogOpen(): boolean {
  if (typeof document === 'undefined') return false;
  if (document.querySelector('[data-testid="inspect-query-drawer"]')) return true;
  const dialogs = document.querySelectorAll('[role="dialog"]');
  for (const el of dialogs) {
    if (
      el.getAttribute('data-testid') !== 'search-palette-dialog' &&
      !el.closest('[data-testid="search-palette-dialog"]')
    ) {
      return true;
    }
  }
  return false;
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tagName = target.tagName.toUpperCase();
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tagName)) return true;
  if (target.isContentEditable) return true;
  if (target.closest('input, textarea, select, [contenteditable="true"], .cm-content, .cm-editor')) {
    return true;
  }
  return false;
}

export function useGlobalShortcuts({
  onToggleSearch,
  onOpenShortcuts,
  isModalOpen = false,
  isSearchOpen = false,
  isOtherModalOpen = false,
}: UseGlobalShortcutsOptions): void {
  const navigate = useNavigate();
  const { mode, setMode } = useExperienceMode();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // 1. Ctrl+K or Cmd+K toggles Search Palette unless another dialog/drawer is blocking
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        const blockedByOtherModal =
          isOtherModalOpen || (isModalOpen && !isSearchOpen) || hasOtherDialogOpen();
        if (blockedByOtherModal) {
          return;
        }
        e.preventDefault();
        onToggleSearch();
        return;
      }

      // Check if typing inside form field or CodeMirror editor
      if (isEditableTarget(e.target)) {
        return;
      }

      // Block global single-key / Shift shortcuts while any modal, dialog, or drawer is open
      if (isModalOpen || isSearchOpen || isOtherModalOpen || hasAnyDialogOpen()) {
        return;
      }

      // 2. '?' opens keyboard shortcuts modal (Shift + / is often ?)
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        onOpenShortcuts();
        return;
      }

      // 3. Shift+D toggles Developer Depth Mode
      if (e.shiftKey && e.key.toUpperCase() === 'D' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setMode(mode === 'developer' ? 'enthusiast' : 'developer');
        return;
      }

      // 4. Navigation hotkeys 1-5 when no modifiers are held
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        // On circuits routes, 2 and 3 are reserved for 2D/3D track view toggles
        const isCircuitsRoute = window.location.pathname.startsWith('/circuits');

        switch (e.key) {
          case '1':
            e.preventDefault();
            navigate('/');
            break;
          case '2':
            if (isCircuitsRoute) break;
            e.preventDefault();
            navigate('/seasons');
            break;
          case '3':
            if (isCircuitsRoute) break;
            e.preventDefault();
            navigate('/telemetry');
            break;
          case '4':
            e.preventDefault();
            navigate('/lab');
            break;
          case '5':
            e.preventDefault();
            navigate('/historian');
            break;
          default:
            break;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [navigate, onToggleSearch, onOpenShortcuts, isModalOpen, isSearchOpen, isOtherModalOpen, mode, setMode]);
}

export default useGlobalShortcuts;
