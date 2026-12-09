import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FavoritesWidget } from '../FavoritesWidget';

describe('FavoritesWidget', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('persists empty favorites when all default drivers and teams are removed', async () => {
    const { unmount } = render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <FavoritesWidget />
      </MemoryRouter>
    );

    expect(await screen.findByText('Max Verstappen')).toBeInTheDocument();
    expect(await screen.findByText('Scuderia Ferrari')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Remove Max Verstappen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Lewis Hamilton' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Charles Leclerc' }));

    fireEvent.click(screen.getByRole('button', { name: 'Remove Scuderia Ferrari' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove McLaren F1 Team' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Red Bull Racing' }));

    expect(window.localStorage.getItem('f1_favorite_drivers')).toBe('[]');
    expect(window.localStorage.getItem('f1_favorite_teams')).toBe('[]');

    unmount();

    // Remounting must stay empty instead of snapping defaults back
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <FavoritesWidget />
      </MemoryRouter>
    );

    expect(screen.getByText('Drivers (0)')).toBeInTheDocument();
    expect(screen.getByText('Constructors (0)')).toBeInTheDocument();
  });

  it('migrates legacy slug IDs to canonical IDs so they can be removed, and links teams to /teams/:id', async () => {
    window.localStorage.setItem('f1_favorite_drivers', JSON.stringify(['max-verstappen', 'VER']));
    window.localStorage.setItem('f1_favorite_teams', JSON.stringify(['red-bull', 'ferrari']));

    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <FavoritesWidget />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Drivers (1)')).toBeInTheDocument();
      expect(screen.getByText('Constructors (2)')).toBeInTheDocument();
    });

    const ferrariLink = screen.getByRole('link', { name: /Scuderia Ferrari/i });
    expect(ferrariLink).toHaveAttribute('href', '/teams/ferrari');

    const redBullLink = screen.getByRole('link', { name: /Red Bull Racing/i });
    expect(redBullLink).toHaveAttribute('href', '/teams/redbull');

    fireEvent.click(screen.getByRole('button', { name: 'Remove Max Verstappen' }));
    expect(screen.getByText('Drivers (0)')).toBeInTheDocument();
  });

  it('recovers gracefully to defaults when localStorage contains malformed JSON', async () => {
    window.localStorage.setItem('f1_favorite_drivers', '{not-valid-json');
    window.localStorage.setItem('f1_favorite_teams', '42');

    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <FavoritesWidget />
      </MemoryRouter>
    );

    expect(await screen.findByText('Max Verstappen')).toBeInTheDocument();
    expect(await screen.findByText('Scuderia Ferrari')).toBeInTheDocument();
    expect(screen.getByText('Drivers (3)')).toBeInTheDocument();
    expect(screen.getByText('Constructors (3)')).toBeInTheDocument();
  });
});
