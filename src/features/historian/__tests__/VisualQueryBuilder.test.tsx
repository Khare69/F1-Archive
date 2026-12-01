import { describe, it, expect, beforeAll, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  VisualQueryBuilder,
  QUESTION_TEMPLATES,
  compileVisualQuery,
  type VisualQueryState,
} from '../components/VisualQueryBuilder';
import { DEFAULT_ENTITY_INDEX } from '../nlParser';
import { sqlClient } from '../sqlClient';

describe('VisualQueryBuilder (Compiled Parameterized SQL + UI)', () => {
  beforeAll(async () => {
    await sqlClient.initDatabase();
  });

  for (const template of QUESTION_TEMPLATES) {
    it(`compiles and executes "${template.id}" against real SQLite with 0 errors`, async () => {
      const state: VisualQueryState = {
        questionType: template.id,
        driverId: template.id === 'world_champions' ? 'michael-schumacher' : '',
        constructorId: template.id === 'constructor_dominance' ? 'ferrari' : '',
        circuitId: template.id === 'circuit_winners' ? 'monaco' : '',
        eraOrYear: template.id === 'season_standings' ? '2024' : 'all',
        topN: 10,
      };

      const compiled = compileVisualQuery(state, DEFAULT_ENTITY_INDEX);
      expect(compiled.sql).toContain('SELECT');

      const result = await sqlClient.executeQuery(compiled.sql, compiled.params);
      expect(result.status).toBe('ok');
      expect(result.rows.length).toBeGreaterThan(0);
    });
  }

  it('compiles combined multi-filter decade and single-year queries accurately', async () => {
    const ferrari2000s = compileVisualQuery(
      {
        questionType: 'most_wins',
        driverId: '',
        constructorId: 'ferrari',
        circuitId: '',
        eraOrYear: '2000s',
        topN: 5,
      },
      DEFAULT_ENTITY_INDEX
    );

    expect(ferrari2000s.params).toEqual(['ferrari', 2000, 2009, 5]);
    const res = await sqlClient.executeQuery(ferrari2000s.sql, ferrari2000s.params);
    expect(res.status).toBe('ok');
    expect(String(res.rows[0].driver)).toContain('Schumacher');

    const monaco2024 = compileVisualQuery(
      {
        questionType: 'circuit_winners',
        driverId: '',
        constructorId: '',
        circuitId: 'monaco',
        eraOrYear: '2024',
        topN: 10,
      },
      DEFAULT_ENTITY_INDEX
    );
    const monacoRes = await sqlClient.executeQuery(monaco2024.sql, monaco2024.params);
    expect(monacoRes.status).toBe('ok');
    expect(String(monacoRes.rows[0].winner)).toContain('Leclerc');
  });

  it('triggers onExecute with updated compiled query when UI dropdowns change', () => {
    const onExecute = vi.fn();
    render(<VisualQueryBuilder entities={DEFAULT_ENTITY_INDEX} onExecute={onExecute} />);

    fireEvent.change(screen.getByLabelText(/QUESTION TYPE/i), {
      target: { value: 'most_poles' },
    });
    expect(onExecute).toHaveBeenCalledTimes(1);
    expect(onExecute.mock.calls[0][0].sql).toContain('grid_position_number = 1');

    fireEvent.change(screen.getByLabelText(/CONSTRUCTOR/i), {
      target: { value: 'ferrari' },
    });
    expect(onExecute).toHaveBeenCalledTimes(2);
    expect(onExecute.mock.calls[1][0].params).toContain('ferrari');
  });
});
