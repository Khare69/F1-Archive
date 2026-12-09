import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderHook, act } from '@testing-library/react';
import { useGlobalShortcuts, isEditableTarget } from '../useGlobalShortcuts';
import { ExperienceModeProvider } from '../../contexts/ExperienceModeContext';

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) =>
  React.createElement(ExperienceModeProvider, null, children);

const mockNavigate = vi.fn();
vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}));

describe('useGlobalShortcuts hook', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    document.body.innerHTML = '';
  });

  describe('isEditableTarget', () => {
    it('returns true for inputs, textareas, selects, and contenteditable', () => {
      const input = document.createElement('input');
      const textarea = document.createElement('textarea');
      const select = document.createElement('select');
      const editableDiv = document.createElement('div');
      editableDiv.setAttribute('contenteditable', 'true');

      expect(isEditableTarget(input)).toBe(true);
      expect(isEditableTarget(textarea)).toBe(true);
      expect(isEditableTarget(select)).toBe(true);
      expect(isEditableTarget(editableDiv)).toBe(true);
    });

    it('returns true for elements inside CodeMirror 6 editors', () => {
      const cmEditor = document.createElement('div');
      cmEditor.className = 'cm-editor';
      const cmContent = document.createElement('div');
      cmContent.className = 'cm-content';
      const cmSpan = document.createElement('span');
      cmContent.appendChild(cmSpan);
      cmEditor.appendChild(cmContent);

      expect(isEditableTarget(cmContent)).toBe(true);
      expect(isEditableTarget(cmSpan)).toBe(true);
    });

    it('returns false for normal buttons, divs, and document.body', () => {
      const div = document.createElement('div');
      const btn = document.createElement('button');

      expect(isEditableTarget(div)).toBe(false);
      expect(isEditableTarget(btn)).toBe(false);
      expect(isEditableTarget(document.body)).toBe(false);
      expect(isEditableTarget(null)).toBe(false);
    });
  });

  describe('Global keyboard shortcuts', () => {
    it('calls onToggleSearch when Ctrl+K or Cmd+K is pressed', () => {
      const onToggleSearch = vi.fn();
      const onOpenShortcuts = vi.fn();

      renderHook(
        () => useGlobalShortcuts({ onToggleSearch, onOpenShortcuts }),
        { wrapper }
      );

      const event = new KeyboardEvent('keydown', {
        key: 'k',
        ctrlKey: true,
        bubbles: true,
      });
      window.dispatchEvent(event);

      expect(onToggleSearch).toHaveBeenCalledTimes(1);
      expect(onOpenShortcuts).not.toHaveBeenCalled();
    });

    it('calls onOpenShortcuts when "?" is pressed on non-editable target', () => {
      const onToggleSearch = vi.fn();
      const onOpenShortcuts = vi.fn();

      renderHook(
        () => useGlobalShortcuts({ onToggleSearch, onOpenShortcuts }),
        { wrapper }
      );

      const event = new KeyboardEvent('keydown', {
        key: '?',
        bubbles: true,
      });
      document.body.dispatchEvent(event);

      expect(onOpenShortcuts).toHaveBeenCalledTimes(1);
    });

    it('ignores "?" and number keys when focus is inside an input', () => {
      const onToggleSearch = vi.fn();
      const onOpenShortcuts = vi.fn();

      renderHook(
        () => useGlobalShortcuts({ onToggleSearch, onOpenShortcuts }),
        { wrapper }
      );

      const input = document.createElement('input');
      document.body.appendChild(input);
      input.focus();

      const questionEvent = new KeyboardEvent('keydown', {
        key: '?',
        bubbles: true,
      });
      input.dispatchEvent(questionEvent);

      expect(onOpenShortcuts).not.toHaveBeenCalled();

      const numEvent = new KeyboardEvent('keydown', {
        key: '2',
        bubbles: true,
      });
      input.dispatchEvent(numEvent);

      expect(mockNavigate).not.toHaveBeenCalled();
    });

    it('navigates to hubs on number keys 1-5 when no modal is open', () => {
      const onToggleSearch = vi.fn();
      const onOpenShortcuts = vi.fn();

      renderHook(
        () =>
          useGlobalShortcuts({
            onToggleSearch,
            onOpenShortcuts,
            isModalOpen: false,
          }),
        { wrapper }
      );

      const key3Event = new KeyboardEvent('keydown', {
        key: '3',
        bubbles: true,
      });
      document.body.dispatchEvent(key3Event);

      expect(mockNavigate).toHaveBeenCalledWith('/telemetry');
    });

    it('does NOT navigate on number keys when a modal is open', () => {
      const onToggleSearch = vi.fn();
      const onOpenShortcuts = vi.fn();

      renderHook(
        () =>
          useGlobalShortcuts({
            onToggleSearch,
            onOpenShortcuts,
            isModalOpen: true,
          }),
        { wrapper }
      );

      const key2Event = new KeyboardEvent('keydown', {
        key: '2',
        bubbles: true,
      });
      document.body.dispatchEvent(key2Event);

      expect(mockNavigate).not.toHaveBeenCalled();
    });

    it('toggles developer mode when Shift+D is pressed', () => {
      const onToggleSearch = vi.fn();
      const onOpenShortcuts = vi.fn();

      localStorage.setItem('f1_archive_experience_mode', 'enthusiast');

      renderHook(
        () =>
          useGlobalShortcuts({
            onToggleSearch,
            onOpenShortcuts,
            isModalOpen: false,
          }),
        { wrapper }
      );

      const shiftDEvent = new KeyboardEvent('keydown', {
        key: 'D',
        shiftKey: true,
        bubbles: true,
      });
      act(() => {
        document.body.dispatchEvent(shiftDEvent);
      });

      expect(localStorage.getItem('f1_archive_experience_mode')).toBe('developer');
    });

    it('blocks ?, Shift+D, and 1-5 when a dialog or inspect drawer is open, while allowing Ctrl+K to toggle search only when no other dialog is open', () => {
      const onToggleSearch = vi.fn();
      const onOpenShortcuts = vi.fn();
      localStorage.setItem('f1_archive_experience_mode', 'enthusiast');

      // Case 1: Only SearchPalette is open -> Ctrl+K toggles it closed; ?, Shift+D, 2 are blocked
      const { unmount } = renderHook(
        () =>
          useGlobalShortcuts({
            onToggleSearch,
            onOpenShortcuts,
            isModalOpen: true,
            isSearchOpen: true,
            isOtherModalOpen: false,
          }),
        { wrapper }
      );

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
      expect(onToggleSearch).toHaveBeenCalledTimes(1);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'D', shiftKey: true, bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true }));
      expect(onOpenShortcuts).not.toHaveBeenCalled();
      expect(localStorage.getItem('f1_archive_experience_mode')).toBe('enthusiast');
      expect(mockNavigate).not.toHaveBeenCalled();

      unmount();
      onToggleSearch.mockClear();

      // Case 2: InspectQueryDrawer in DOM blocks Ctrl+K, ?, Shift+D, and 2 even if props didn't flag it
      const drawer = document.createElement('div');
      drawer.setAttribute('data-testid', 'inspect-query-drawer');
      document.body.appendChild(drawer);

      renderHook(
        () => useGlobalShortcuts({ onToggleSearch, onOpenShortcuts }),
        { wrapper }
      );

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'D', shiftKey: true, bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true }));
      expect(onToggleSearch).not.toHaveBeenCalled();
      expect(onOpenShortcuts).not.toHaveBeenCalled();
      expect(localStorage.getItem('f1_archive_experience_mode')).toBe('enthusiast');
      expect(mockNavigate).not.toHaveBeenCalled();
    });
  });
});
