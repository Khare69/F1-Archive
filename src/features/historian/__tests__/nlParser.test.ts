import { describe, it, expect } from 'vitest';
import {
  parseNaturalLanguageQuery,
  formatSqlWithBoundParamsForDisplay,
  DEFAULT_ENTITY_INDEX
} from '../nlParser';

describe('Natural Language Query Parser (nlParser)', () => {
  it('does not match common English words like best, long, hill, king as drivers', () => {
    const result = parseNaturalLanguageQuery('best race at silverstone', DEFAULT_ENTITY_INDEX);
    expect(result.matched).toBe(true);
    // Should match the circuit 'silverstone' rather than misinterpreting 'best' as a driver
    expect(result.params).toContain('silverstone');
    expect(result.params).not.toContain('graham-hill');
    expect(result.params).not.toContain('damon-hill');
  });

  it('extracts multiple entities simultaneously: driver, circuit, and year', () => {
    const query = 'How many times did Hamilton win at Silverstone in 2020?';
    const result = parseNaturalLanguageQuery(query, DEFAULT_ENTITY_INDEX);

    expect(result.matched).toBe(true);
    expect(result.sql).toContain('WHERE');
    expect(result.params).toContain('lewis-hamilton');
    expect(result.params).toContain('silverstone');
    expect(result.params).toContain(2020);
  });

  it('handles apostrophe and accented driver names safely with parameterized bindings', () => {
    const customIndex = {
      ...DEFAULT_ENTITY_INDEX,
      drivers: [
        ...DEFAULT_ENTITY_INDEX.drivers,
        {
          id: 'jerome-dambrosio',
          name: "Jérôme d'Ambrosio",
          surname: "d'Ambrosio",
          aliases: ["d'ambrosio", 'jerome dambrosio']
        }
      ]
    };

    const query = "Jérôme d'Ambrosio career stats";
    const result = parseNaturalLanguageQuery(query, customIndex);

    expect(result.matched).toBe(true);
    expect(result.params).toContain('jerome-dambrosio');
    // Ensure the generated SQL uses parameter placeholders, not raw unescaped string injection
    expect(result.sql).toContain('WHERE d.id = ?');
  });

  it('returns explicit unrecognized state with suggestions for nonsense queries', () => {
    const result = parseNaturalLanguageQuery('xyzzy gibberish 99999', DEFAULT_ENTITY_INDEX);

    expect(result.matched).toBe(false);
    expect(result.category).toBe('unrecognized');
    expect(result.title).toBe('Query Not Understood');
    expect(result.sql).toBe('');
    expect(result.params).toEqual([]);
    expect(result.suggestions).toBeDefined();
    expect(result.suggestions!.length).toBeGreaterThan(0);
  });

  it('formats SQL with bound parameters safely for display, escaping single quotes', () => {
    const sql = 'SELECT * FROM driver WHERE name = ? AND year = ?;';
    const params = ["O'Connor", 1995];
    const formatted = formatSqlWithBoundParamsForDisplay(sql, params);

    expect(formatted).toBe("SELECT * FROM driver WHERE name = 'O''Connor' AND year = 1995;");
  });

  it('matches multi-driver head-to-head queries without colliding surnames', () => {
    const sennaProst = parseNaturalLanguageQuery('1988 Senna vs Prost title battle', DEFAULT_ENTITY_INDEX);
    expect(sennaProst.matched).toBe(true);
    expect(sennaProst.compareDrivers).toEqual(['ayrton-senna', 'alain-prost']);
    expect(sennaProst.sql).toContain('ayrton-senna');

    const hamVer = parseNaturalLanguageQuery('Compare Hamilton and Verstappen', DEFAULT_ENTITY_INDEX);
    expect(hamVer.matched).toBe(true);
    expect(hamVer.compareDrivers).toEqual(['lewis-hamilton', 'max-verstappen']);
    expect(hamVer.params).toEqual(['lewis-hamilton', 'max-verstappen']);
  });

  it('handles Circuit + Year and Constructor + Decade natural queries cleanly', () => {
    const monaco2024 = parseNaturalLanguageQuery('Who won Monaco in 2024?', DEFAULT_ENTITY_INDEX);
    expect(monaco2024.matched).toBe(true);
    expect(monaco2024.params).toEqual(['monaco', 2024]);
    expect(monaco2024.sql).toContain('r.circuit_id = ? AND r.year = ?');

    const ferrari2000s = parseNaturalLanguageQuery('Ferrari wins in the 2000s', DEFAULT_ENTITY_INDEX);
    expect(ferrari2000s.matched).toBe(true);
    expect(ferrari2000s.params).toEqual(['ferrari', 2000, 2009]);
    expect(ferrari2000s.sql).toContain('BETWEEN ? AND ?');
  });

  it('uses canonical F1DB circuit and lineage constructor IDs', () => {
    const spa = parseNaturalLanguageQuery('Who won at Spa?', DEFAULT_ENTITY_INDEX);
    expect(spa.matched).toBe(true);
    expect(spa.params).toContain('spa-francorchamps');

    const alpine = parseNaturalLanguageQuery('Alpine wins', DEFAULT_ENTITY_INDEX);
    expect(alpine.matched).toBe(true);
    expect(alpine.params).toEqual(['alpine']);

    const renault = parseNaturalLanguageQuery('Renault statistics', DEFAULT_ENTITY_INDEX);
    expect(renault.matched).toBe(true);
    expect(renault.params).toEqual(['renault']);

    const alphaTauri = parseNaturalLanguageQuery('AlphaTauri stats', DEFAULT_ENTITY_INDEX);
    expect(alphaTauri.matched).toBe(true);
    expect(alphaTauri.params).toEqual(['alphatauri']);

    const toroRosso = parseNaturalLanguageQuery('Toro Rosso stats', DEFAULT_ENTITY_INDEX);
    expect(toroRosso.matched).toBe(true);
    expect(toroRosso.params).toEqual(['toro-rosso']);
  });

  it('respects poles, podiums, and constructor standings intents across branches', () => {
    const monacoPole = parseNaturalLanguageQuery('Monaco 2024 pole', DEFAULT_ENTITY_INDEX);
    expect(monacoPole.matched).toBe(true);
    expect(monacoPole.params).toEqual(['monaco', 2024]);
    expect(monacoPole.sql).toContain('rr.grid_position_number = 1');

    const hamiltonPoles = parseNaturalLanguageQuery('Hamilton poles', DEFAULT_ENTITY_INDEX);
    expect(hamiltonPoles.matched).toBe(true);
    expect(hamiltonPoles.params).toEqual(['lewis-hamilton']);
    expect(hamiltonPoles.sql).toContain('rr.grid_position_number = 1');

    const constructorStandings = parseNaturalLanguageQuery('2021 constructor standings', DEFAULT_ENTITY_INDEX);
    expect(constructorStandings.matched).toBe(true);
    expect(constructorStandings.params).toEqual([2021]);
    expect(constructorStandings.sql).toContain('season_constructor_standing');

    // Short queries like "Monaco 2024" must not be hijacked by preset substring matching
    const monaco2024 = parseNaturalLanguageQuery('Monaco 2024', DEFAULT_ENTITY_INDEX);
    expect(monaco2024.matched).toBe(true);
    expect(monaco2024.params).toEqual(['monaco', 2024]);
  });

  it('formats bound SQL parameters safely without replacing ? inside single-quoted literals', () => {
    const formatted = formatSqlWithBoundParamsForDisplay(
      "SELECT '?' AS literal_q, 'it''s ?' AS escaped_q FROM race_result WHERE driver_id = ? AND year = ?",
      ['lewis-hamilton', 2020]
    );
    expect(formatted).toContain("'?' AS literal_q");
    expect(formatted).toContain("'it''s ?' AS escaped_q");
    expect(formatted).toContain("driver_id = 'lewis-hamilton' AND year = 2020");
  });
});
