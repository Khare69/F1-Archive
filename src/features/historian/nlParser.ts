import { EntityIndex, ParsedNaturalQuery } from './types';
import { HISTORIAN_PRESETS } from './presets';

// Stopwords that collide with driver surnames or circuit places
const STOPWORDS = new Set([
  'best', 'long', 'king', 'hill', 'hall', 'bell', 'park', 'west',
  'hart', 'bond', 'rose', 'wolf', 'moss', 'fast', 'race', 'win',
  'star', 'gold', 'white', 'brown', 'green', 'young', 'short',
  'cross', 'burns', 'speed', 'power'
]);

function normalizeString(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const regexCache = new Map<string, RegExp>();

function getWordBoundaryRegex(normTerm: string): RegExp {
  let cached = regexCache.get(normTerm);
  if (!cached) {
    cached = new RegExp(`(?<![a-z0-9])${escapeRegExp(normTerm)}(?![a-z0-9])`, 'i');
    regexCache.set(normTerm, cached);
  }
  return cached;
}

function hasWordBoundaryMatchNorm(normText: string, rawTerm: string): boolean {
  const normTerm = normalizeString(rawTerm);
  if (!normTerm) return false;
  return getWordBoundaryRegex(normTerm).test(normText);
}

function consumeMatchedTerm(normText: string, rawTerm: string): string {
  const normTerm = normalizeString(rawTerm);
  if (!normTerm) return normText;
  const regex = new RegExp(`(?<![a-z0-9])${escapeRegExp(normTerm)}(?![a-z0-9])`, 'gi');
  return normText.replace(regex, ' ');
}

function tokenizeNormalized(str: string): string[] {
  return normalizeString(str)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0);
}

function hasHighPresetOverlap(normInput: string, candidate: string): boolean {
  const normCandidate = normalizeString(candidate);
  if (!normCandidate) return false;
  if (normInput === normCandidate) return true;

  const inputTokens = tokenizeNormalized(normInput);
  const candidateTokens = tokenizeNormalized(normCandidate);
  if (inputTokens.length < 3 || candidateTokens.length < 3) return false;

  const inputSet = new Set(inputTokens);
  const candidateSet = new Set(candidateTokens);
  let overlap = 0;
  for (const tok of inputSet) {
    if (candidateSet.has(tok)) overlap++;
  }

  const inputCoverage = overlap / inputSet.size;
  const candidateCoverage = overlap / candidateSet.size;
  return inputCoverage >= 0.8 && candidateCoverage >= 0.8;
}

// Built-in entity index aligned with canonical F1DB SQLite IDs
export const DEFAULT_ENTITY_INDEX: EntityIndex = {
  drivers: [
    { id: 'lewis-hamilton', name: 'Lewis Hamilton', surname: 'Hamilton', aliases: ['hamilton', 'sir lewis'] },
    { id: 'michael-schumacher', name: 'Michael Schumacher', surname: 'Schumacher', aliases: ['schumacher', 'schumi'] },
    { id: 'ayrton-senna', name: 'Ayrton Senna', surname: 'Senna', aliases: ['senna'] },
    { id: 'alain-prost', name: 'Alain Prost', surname: 'Prost', aliases: ['prost', 'the professor'] },
    { id: 'max-verstappen', name: 'Max Verstappen', surname: 'Verstappen', aliases: ['verstappen'] },
    { id: 'sebastian-vettel', name: 'Sebastian Vettel', surname: 'Vettel', aliases: ['vettel'] },
    { id: 'fernando-alonso', name: 'Fernando Alonso', surname: 'Alonso', aliases: ['alonso'] },
    { id: 'kimi-raikkonen', name: 'Kimi Räikkönen', surname: 'Räikkönen', aliases: ['raikkonen', 'the iceman'] },
    { id: 'charles-leclerc', name: 'Charles Leclerc', surname: 'Leclerc', aliases: ['leclerc'] },
    { id: 'lando-norris', name: 'Lando Norris', surname: 'Norris', aliases: ['norris'] },
    { id: 'nico-rosberg', name: 'Nico Rosberg', surname: 'Rosberg', aliases: ['rosberg'] },
    { id: 'nico-hulkenberg', name: 'Nico Hülkenberg', surname: 'Hülkenberg', aliases: ['hulkenberg', 'hulk'] },
    { id: 'sergio-perez', name: 'Sergio Pérez', surname: 'Pérez', aliases: ['perez', 'checo'] },
    { id: 'valtteri-bottas', name: 'Valtteri Bottas', surname: 'Bottas', aliases: ['bottas'] },
    { id: 'rubens-barrichello', name: 'Rubens Barrichello', surname: 'Barrichello', aliases: ['barrichello'] },
    { id: 'david-coulthard', name: 'David Coulthard', surname: 'Coulthard', aliases: ['coulthard'] },
    { id: 'juan-manuel-fangio', name: 'Juan Manuel Fangio', surname: 'Fangio', aliases: ['fangio'] },
    { id: 'niki-lauda', name: 'Niki Lauda', surname: 'Lauda', aliases: ['lauda'] },
    { id: 'jim-clark', name: 'Jim Clark', surname: 'Clark', aliases: ['clark'] },
    { id: 'jackie-stewart', name: 'Jackie Stewart', surname: 'Stewart', aliases: ['stewart'] },
    { id: 'damon-hill', name: 'Damon Hill', surname: 'Hill', aliases: ['damon hill'] },
    { id: 'graham-hill', name: 'Graham Hill', surname: 'Hill', aliases: ['graham hill'] },
    { id: 'stirling-moss', name: 'Stirling Moss', surname: 'Moss', aliases: ['stirling moss'] },
    { id: 'jerome-dambrosio', name: "Jérôme d'Ambrosio", surname: "d'Ambrosio", aliases: ["d'ambrosio", 'dambrosio', 'jerome dambrosio'] }
  ],
  constructors: [
    { id: 'ferrari', name: 'Ferrari', aliases: ['scuderia ferrari', 'ferrari'] },
    { id: 'mclaren', name: 'McLaren', aliases: ['mclaren racing', 'mclaren'] },
    { id: 'mercedes', name: 'Mercedes', aliases: ['mercedes-amg', 'mercedes'] },
    { id: 'red-bull', name: 'Red Bull', aliases: ['red bull racing', 'red bull', 'rbr'] },
    { id: 'williams', name: 'Williams', aliases: ['williams racing', 'williams'] },
    { id: 'renault', name: 'Renault', aliases: ['renault f1', 'renault'] },
    { id: 'alpine', name: 'Alpine', aliases: ['alpine', 'alpine f1', 'bwt alpine'] },
    { id: 'aston-martin', name: 'Aston Martin', aliases: ['aston martin'] },
    { id: 'audi', name: 'Audi', aliases: ['audi'] },
    { id: 'cadillac', name: 'Cadillac', aliases: ['cadillac'] },
    { id: 'haas', name: 'Haas', aliases: ['haas f1 team', 'haas'] },
    { id: 'toro-rosso', name: 'Toro Rosso', aliases: ['toro rosso', 'scuderia toro rosso'] },
    { id: 'alphatauri', name: 'AlphaTauri', aliases: ['alphatauri', 'alpha tauri'] },
    { id: 'rb', name: 'RB', aliases: ['rb', 'vcarb'] },
    { id: 'racing-bulls', name: 'Racing Bulls', aliases: ['racing bulls'] }
  ],
  circuits: [
    { id: 'monza', name: 'Monza', aliases: ['monza', 'autodromo nazionale di monza', 'temple of speed'] },
    { id: 'silverstone', name: 'Silverstone', aliases: ['silverstone', 'silverstone circuit'] },
    { id: 'spa-francorchamps', name: 'Spa-Francorchamps', aliases: ['spa', 'spa-francorchamps'] },
    { id: 'monaco', name: 'Monaco', aliases: ['monaco', 'monte carlo', 'circuit de monaco'] },
    { id: 'suzuka', name: 'Suzuka', aliases: ['suzuka', 'suzuka circuit'] },
    { id: 'interlagos', name: 'Interlagos', aliases: ['interlagos', 'autodromo jose carlos pace', 'brazil'] },
    { id: 'austin', name: 'COTA (Austin)', aliases: ['austin', 'cota', 'circuit of the americas'] },
    { id: 'bahrain', name: 'Bahrain', aliases: ['bahrain', 'sakhir'] },
    { id: 'melbourne', name: 'Melbourne (Albert Park)', aliases: ['albert park', 'melbourne'] },
    { id: 'montreal', name: 'Montreal (Gilles Villeneuve)', aliases: ['montreal', 'circuit gilles villeneuve'] }
  ]
};

/**
 * Quote-aware display formatter for bound SQLite `?` placeholders.
 * Never substitutes `?` inside single-quoted (`''`-escaped) or double-quoted SQL literals.
 */
export function formatSqlWithBoundParamsForDisplay(sql: string, params: (string | number)[]): string {
  if (!params || params.length === 0) return sql;

  let paramIdx = 0;
  let inSingle = false;
  let inDouble = false;
  let out = '';

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];

    if (!inSingle && !inDouble) {
      if (ch === "'") {
        inSingle = true;
        out += ch;
      } else if (ch === '"') {
        inDouble = true;
        out += ch;
      } else if (ch === '?' && paramIdx < params.length) {
        const val = params[paramIdx++];
        if (typeof val === 'number') {
          out += String(val);
        } else {
          out += `'${String(val).replace(/'/g, "''")}'`;
        }
      } else {
        out += ch;
      }
    } else if (inSingle) {
      out += ch;
      if (ch === "'") {
        if (i + 1 < sql.length && sql[i + 1] === "'") {
          out += sql[++i];
        } else {
          inSingle = false;
        }
      }
    } else {
      out += ch;
      if (ch === '"') {
        if (i + 1 < sql.length && sql[i + 1] === '"') {
          out += sql[++i];
        } else {
          inDouble = false;
        }
      }
    }
  }

  return out;
}

type QueryIntent = 'wins' | 'poles' | 'podiums' | 'standings' | 'results';

function buildPositionClause(intent: QueryIntent, tableAlias = 'rr'): { filter: string; label: string } {
  if (intent === 'wins') {
    return { filter: ` AND ${tableAlias}.position_number = 1`, label: 'victories' };
  }
  if (intent === 'poles') {
    return { filter: ` AND ${tableAlias}.grid_position_number = 1`, label: 'pole positions' };
  }
  if (intent === 'podiums') {
    return { filter: ` AND ${tableAlias}.position_number IN (1, 2, 3)`, label: 'podiums' };
  }
  return { filter: '', label: 'results' };
}

export function parseNaturalLanguageQuery(
  rawInput: string,
  entityIndex: EntityIndex = DEFAULT_ENTITY_INDEX
): ParsedNaturalQuery {
  const input = rawInput.trim();
  if (!input) {
    return {
      matched: false,
      title: 'Query Not Understood',
      explanation: 'Please enter a search prompt or question.',
      sql: '',
      params: [],
      category: 'unrecognized',
      chartType: 'table',
      suggestions: [
        'Top 10 All-Time Grand Prix Winners',
        'Lewis Hamilton wins at Silverstone',
        '2021 World Championship standings',
        'Monza all-time race winners'
      ]
    };
  }

  const normInput = normalizeString(input);

  // 1. Check exact or high-token-overlap match with presets
  for (const preset of HISTORIAN_PRESETS) {
    if (
      hasHighPresetOverlap(normInput, preset.naturalPrompt) ||
      hasHighPresetOverlap(normInput, preset.title)
    ) {
      return {
        matched: true,
        title: preset.title,
        explanation: preset.explanation,
        sql: preset.sql,
        params: [],
        category: preset.category,
        chartType: preset.chartType
      };
    }
  }

  // 2. Extract multi-entity slots
  let decadeStart: number | null = null;
  let decadeEnd: number | null = null;
  const decadeMatch = normInput.match(/\b(19[5-9]0|20[0-2]0)s\b/);
  if (decadeMatch) {
    decadeStart = parseInt(decadeMatch[1], 10);
    decadeEnd = decadeStart + 9;
  }

  let extractedYear: number | null = null;
  const yearMatch = normInput.match(/\b(19\d\d|20[0-2]\d)\b/);
  if (yearMatch) {
    extractedYear = parseInt(yearMatch[1], 10);
  }

  // Extract up to 2 distinct drivers (Pass 1: full names/multi-word aliases, Pass 2: single-word surnames/aliases)
  const matchedDrivers: Array<{ id: string; name: string }> = [];
  let remainingDriverText = normInput;

  for (const driver of entityIndex.drivers) {
    if (matchedDrivers.length >= 2) break;
    if (hasWordBoundaryMatchNorm(remainingDriverText, driver.name)) {
      matchedDrivers.push(driver);
      remainingDriverText = consumeMatchedTerm(remainingDriverText, driver.name);
      continue;
    }
    const multiWordAlias = (driver.aliases || []).find((alias) => {
      const normAlias = normalizeString(alias);
      return normAlias.includes(' ') && !STOPWORDS.has(normAlias) && hasWordBoundaryMatchNorm(remainingDriverText, normAlias);
    });
    if (multiWordAlias) {
      matchedDrivers.push(driver);
      remainingDriverText = consumeMatchedTerm(remainingDriverText, multiWordAlias);
    }
  }

  for (const driver of entityIndex.drivers) {
    if (matchedDrivers.length >= 2) break;
    if (matchedDrivers.some((d) => d.id === driver.id)) continue;

    const aliasMatch = (driver.aliases || []).find((alias) => {
      const normAlias = normalizeString(alias);
      if (STOPWORDS.has(normAlias) || normAlias.length < 3) return false;
      return hasWordBoundaryMatchNorm(remainingDriverText, normAlias);
    });
    if (aliasMatch) {
      matchedDrivers.push(driver);
      remainingDriverText = consumeMatchedTerm(remainingDriverText, aliasMatch);
      continue;
    }

    const normSurname = normalizeString(driver.surname);
    if (normSurname.length >= 3 && !STOPWORDS.has(normSurname) && hasWordBoundaryMatchNorm(remainingDriverText, normSurname)) {
      matchedDrivers.push(driver);
      remainingDriverText = consumeMatchedTerm(remainingDriverText, normSurname);
    }
  }

  const matchedDriver = matchedDrivers[0] ?? null;

  // Extract constructor
  let matchedConstructor: { id: string; name: string } | null = null;
  for (const constructor of entityIndex.constructors) {
    if (hasWordBoundaryMatchNorm(normInput, constructor.name)) {
      matchedConstructor = constructor;
      break;
    }
    const aliasMatch = (constructor.aliases || []).some((alias) => {
      const normAlias = normalizeString(alias);
      if (STOPWORDS.has(normAlias)) return false;
      return hasWordBoundaryMatchNorm(normInput, normAlias);
    });
    if (aliasMatch) {
      matchedConstructor = constructor;
      break;
    }
  }

  // Extract circuit
  let matchedCircuit: { id: string; name: string } | null = null;
  for (const circuit of entityIndex.circuits) {
    if (hasWordBoundaryMatchNorm(normInput, circuit.name)) {
      matchedCircuit = circuit;
      break;
    }
    const aliasMatch = (circuit.aliases || []).some((alias) => {
      const normAlias = normalizeString(alias);
      if (STOPWORDS.has(normAlias)) return false;
      return hasWordBoundaryMatchNorm(normInput, normAlias);
    });
    if (aliasMatch) {
      matchedCircuit = circuit;
      break;
    }
  }

  // Determine user intent
  let intent: QueryIntent = 'results';
  if (/\b(win|wins|won|victories|victory|winner|winners|first)\b/i.test(normInput)) {
    intent = 'wins';
  } else if (/\b(pole|poles|qualifying)\b/i.test(normInput)) {
    intent = 'poles';
  } else if (/\b(podium|podiums|top 3)\b/i.test(normInput)) {
    intent = 'podiums';
  } else if (/\b(standing|standings|championship|champion|champions|points|title|titles)\b/i.test(normInput)) {
    intent = 'standings';
  }

  const asksConstructorStandings = /\b(constructor|constructors|team|teams|wcc)\b/i.test(normInput);

  // 3. Synthesize parameterized SQL queries based on extracted slots
  // Case 0: Multi-driver head-to-head comparison
  if (matchedDrivers.length >= 2) {
    const [dA, dB] = matchedDrivers;
    if (extractedYear === 1988 && new Set([dA.id, dB.id]).has('ayrton-senna') && new Set([dA.id, dB.id]).has('alain-prost')) {
      const sennaProstPreset = HISTORIAN_PRESETS.find((p) => p.id === 'senna-vs-prost-1988');
      if (sennaProstPreset) {
        return {
          matched: true,
          title: sennaProstPreset.title,
          explanation: sennaProstPreset.explanation,
          sql: sennaProstPreset.sql,
          params: [],
          category: sennaProstPreset.category,
          chartType: sennaProstPreset.chartType,
          compareDrivers: ['ayrton-senna', 'alain-prost']
        };
      }
    }

    if (extractedYear) {
      const sql = `SELECT d.name AS driver,
       COALESCE(sds.points, SUM(rr.points)) AS official_points,
       SUM(rr.points) AS gross_points,
       SUM(CASE WHEN rr.position_number = 1 THEN 1 ELSE 0 END) AS wins,
       SUM(CASE WHEN rr.position_number IN (1, 2, 3) THEN 1 ELSE 0 END) AS podiums,
       SUM(CASE WHEN rr.grid_position_number = 1 THEN 1 ELSE 0 END) AS poles
FROM race_result rr
JOIN race r ON rr.race_id = r.id
JOIN driver d ON rr.driver_id = d.id
LEFT JOIN season_driver_standing sds ON sds.driver_id = d.id AND sds.year = r.year
WHERE r.year = ? AND d.id IN (?, ?)
GROUP BY d.id, d.name, sds.points
ORDER BY official_points DESC, wins DESC;`;

      return {
        matched: true,
        title: `${extractedYear}: ${dA.name} vs ${dB.name}`,
        explanation: `Head-to-head ${extractedYear} season comparison of official points, race wins, podiums, and poles between ${dA.name} and ${dB.name}.`,
        sql,
        params: [extractedYear, dA.id, dB.id],
        category: 'drivers',
        chartType: 'bar',
        compareDrivers: [dA.id, dB.id]
      };
    }

    const sql = `SELECT d.name AS driver,
       d.total_championship_wins AS titles,
       d.total_race_wins AS wins,
       d.total_podiums AS podiums,
       d.total_pole_positions AS poles,
       d.total_race_starts AS starts
FROM driver d
WHERE d.id IN (?, ?)
ORDER BY d.total_race_wins DESC;`;

    return {
      matched: true,
      title: `Career Comparison: ${dA.name} vs ${dB.name}`,
      explanation: `Side-by-side all-time career statistics comparing ${dA.name} and ${dB.name}.`,
      sql,
      params: [dA.id, dB.id],
      category: 'drivers',
      chartType: 'bar',
      compareDrivers: [dA.id, dB.id]
    };
  }

  // Case A: Driver + Circuit + Year
  if (matchedDriver && matchedCircuit && extractedYear) {
    const { filter: positionFilter, label: metricLabel } = buildPositionClause(intent);
    const sql = `SELECT r.year, r.official_name AS race_name, c.name AS circuit, d.name AS driver,
       rr.grid_position_number AS start_pos, rr.position_number AS finish_pos, rr.points
FROM race_result rr
JOIN race r ON rr.race_id = r.id
JOIN circuit c ON r.circuit_id = c.id
JOIN driver d ON rr.driver_id = d.id
WHERE rr.driver_id = ? AND r.circuit_id = ? AND r.year = ?${positionFilter}
ORDER BY r.date ASC;`;

    return {
      matched: true,
      title: `${matchedDriver.name} at ${matchedCircuit.name} (${extractedYear})`,
      explanation: `Analyzes race ${metricLabel} for ${matchedDriver.name} at ${matchedCircuit.name} during the ${extractedYear} season.`,
      sql,
      params: [matchedDriver.id, matchedCircuit.id, extractedYear],
      category: 'drivers',
      chartType: 'table'
    };
  }

  // Case B: Driver + Circuit
  if (matchedDriver && matchedCircuit) {
    const { filter: positionFilter, label: metricLabel } = buildPositionClause(intent);
    const sql = `SELECT r.year, r.official_name AS grand_prix,
       rr.grid_position_number AS grid, rr.position_number AS finish, rr.points
FROM race_result rr
JOIN race r ON rr.race_id = r.id
JOIN circuit c ON r.circuit_id = c.id
JOIN driver d ON rr.driver_id = d.id
WHERE rr.driver_id = ? AND r.circuit_id = ?${positionFilter}
ORDER BY r.year DESC;`;

    return {
      matched: true,
      title: `${matchedDriver.name} at ${matchedCircuit.name}`,
      explanation: `Historical record of ${metricLabel} for ${matchedDriver.name} at ${matchedCircuit.name} across all seasons.`,
      sql,
      params: [matchedDriver.id, matchedCircuit.id],
      category: 'circuits',
      chartType: 'table'
    };
  }

  // Case C: Driver + Year
  if (matchedDriver && extractedYear) {
    if (intent === 'standings') {
      const sql = `SELECT sds.year, d.name AS driver, sds.position_number AS championship_pos,
       sds.points, sds.championship_won
FROM season_driver_standing sds
JOIN driver d ON sds.driver_id = d.id
WHERE sds.driver_id = ? AND sds.year = ?;`;

      return {
        matched: true,
        title: `${matchedDriver.name} — ${extractedYear} Championship Standing`,
        explanation: `Official ${extractedYear} World Drivers Championship position and points total for ${matchedDriver.name}.`,
        sql,
        params: [matchedDriver.id, extractedYear],
        category: 'drivers',
        chartType: 'table'
      };
    }

    const { filter: positionFilter, label: metricLabel } = buildPositionClause(intent);
    const sql = `SELECT r.round, r.official_name AS grand_prix,
       rr.grid_position_number AS start_pos, rr.position_number AS finish_pos,
       rr.points, rr.fastest_lap
FROM race_result rr
JOIN race r ON rr.race_id = r.id
JOIN driver d ON rr.driver_id = d.id
WHERE rr.driver_id = ? AND r.year = ?${positionFilter}
ORDER BY r.round ASC;`;

    return {
      matched: true,
      title: `${matchedDriver.name} — ${extractedYear} Season ${intent === 'results' ? 'Results' : metricLabel.toUpperCase()}`,
      explanation: `Race-by-race ${metricLabel} breakdown for ${matchedDriver.name} throughout the ${extractedYear} World Championship season.`,
      sql,
      params: [matchedDriver.id, extractedYear],
      category: 'drivers',
      chartType: 'table'
    };
  }

  // Case C2: Circuit + Year (respects wins, poles, podiums, results)
  if (matchedCircuit && extractedYear && !matchedDriver) {
    const effectiveIntent: QueryIntent = intent === 'results' ? 'wins' : intent;
    const { filter: positionFilter, label: metricLabel } = buildPositionClause(effectiveIntent);
    const roleLabel =
      effectiveIntent === 'poles'
        ? 'Pole Sitter'
        : effectiveIntent === 'podiums'
        ? 'Podium Finishers'
        : 'Grand Prix Winner';

    const sql = `SELECT r.year, r.round, r.official_name AS grand_prix,
       d.name AS driver, co.name AS constructor,
       rr.grid_position_number AS grid, rr.position_number AS finish, rr.laps, rr.time
FROM race_result rr
JOIN race r ON rr.race_id = r.id
JOIN driver d ON rr.driver_id = d.id
JOIN constructor co ON rr.constructor_id = co.id
WHERE r.circuit_id = ? AND r.year = ?${positionFilter}
ORDER BY r.round ASC, rr.position_display_order ASC;`;

    return {
      matched: true,
      title: `${extractedYear} ${roleLabel} at ${matchedCircuit.name}`,
      explanation: `Official ${metricLabel} classification at ${matchedCircuit.name} during the ${extractedYear} season.`,
      sql,
      params: [matchedCircuit.id, extractedYear],
      category: 'circuits',
      chartType: 'table'
    };
  }

  // Case C3: Constructor + Decade
  if (matchedConstructor && decadeStart !== null && decadeEnd !== null) {
    const effectiveIntent: QueryIntent = intent === 'results' || intent === 'standings' ? 'wins' : intent;
    const { filter: positionFilter, label: metricLabel } = buildPositionClause(effectiveIntent);
    const metricAlias = effectiveIntent === 'poles' ? 'poles' : effectiveIntent === 'podiums' ? 'podiums' : 'wins';

    const sql = `SELECT r.year,
       COUNT(*) AS ${metricAlias},
       COUNT(DISTINCT rr.driver_id) AS drivers
FROM race_result rr
JOIN race r ON rr.race_id = r.id
WHERE rr.constructor_id = ? AND r.year BETWEEN ? AND ?${positionFilter}
GROUP BY r.year
ORDER BY r.year ASC;`;

    return {
      matched: true,
      title: `${matchedConstructor.name} ${metricAlias.toUpperCase()} in the ${decadeStart}s`,
      explanation: `Year-by-year Grand Prix ${metricLabel} achieved by ${matchedConstructor.name} across ${decadeStart}–${decadeEnd}.`,
      sql,
      params: [matchedConstructor.id, decadeStart, decadeEnd],
      category: 'constructors',
      chartType: 'bar'
    };
  }

  // Case C4: Constructor + Year
  if (matchedConstructor && extractedYear) {
    if (intent === 'standings') {
      const sql = `SELECT scs.year, c.name AS constructor, scs.position_number AS championship_pos,
       scs.points, scs.championship_won
FROM season_constructor_standing scs
JOIN constructor c ON scs.constructor_id = c.id
WHERE scs.constructor_id = ? AND scs.year = ?;`;

      return {
        matched: true,
        title: `${matchedConstructor.name} — ${extractedYear} Constructor Standing`,
        explanation: `Official ${extractedYear} World Constructors Championship standing for ${matchedConstructor.name}.`,
        sql,
        params: [matchedConstructor.id, extractedYear],
        category: 'constructors',
        chartType: 'table'
      };
    }

    const { filter: positionFilter, label: metricLabel } = buildPositionClause(intent);
    const sql = `SELECT r.round, r.official_name AS grand_prix, d.name AS driver,
       rr.grid_position_number AS grid, rr.position_number AS finish, rr.points
FROM race_result rr
JOIN race r ON rr.race_id = r.id
JOIN driver d ON rr.driver_id = d.id
WHERE rr.constructor_id = ? AND r.year = ?${positionFilter}
ORDER BY r.round ASC, rr.position_display_order ASC;`;

    return {
      matched: true,
      title: `${matchedConstructor.name} — ${extractedYear} ${metricLabel.toUpperCase()}`,
      explanation: `${extractedYear} Grand Prix ${metricLabel} for ${matchedConstructor.name}.`,
      sql,
      params: [matchedConstructor.id, extractedYear],
      category: 'constructors',
      chartType: 'table'
    };
  }

  // Case D: Driver Only
  if (matchedDriver) {
    if (intent === 'wins' || intent === 'poles' || intent === 'podiums') {
      const { filter: positionFilter, label: metricLabel } = buildPositionClause(intent);
      const sql = `SELECT r.year, r.official_name AS grand_prix, c.name AS circuit,
       rr.grid_position_number AS grid, rr.position_number AS finish, co.name AS constructor
FROM race_result rr
JOIN race r ON rr.race_id = r.id
JOIN circuit c ON r.circuit_id = c.id
JOIN driver d ON rr.driver_id = d.id
JOIN constructor co ON rr.constructor_id = co.id
WHERE rr.driver_id = ?${positionFilter}
ORDER BY r.date DESC;`;

      return {
        matched: true,
        title: `${matchedDriver.name} Career ${metricLabel.toUpperCase()}`,
        explanation: `Every Formula 1 World Championship ${metricLabel} entry recorded for ${matchedDriver.name}.`,
        sql,
        params: [matchedDriver.id],
        category: 'drivers',
        chartType: 'table'
      };
    }

    const sql = `SELECT d.name, co.name AS nationality,
       d.total_championship_wins AS titles, d.total_race_wins AS wins,
       d.total_podiums AS podiums, d.total_pole_positions AS poles,
       d.total_fastest_laps AS fastest_laps, d.total_race_starts AS starts
FROM driver d
LEFT JOIN country co ON d.nationality_country_id = co.id
WHERE d.id = ?;`;

    return {
      matched: true,
      title: `${matchedDriver.name} Career Overview`,
      explanation: `Official career statistics and World Championship achievements for ${matchedDriver.name}.`,
      sql,
      params: [matchedDriver.id],
      category: 'drivers',
      chartType: 'table'
    };
  }

  // Case E: Season Standings (Year Only -> Driver or Constructor Standings)
  if (extractedYear) {
    if (asksConstructorStandings) {
      const sql = `SELECT scs.position_number AS pos, c.name AS constructor,
       scs.points, scs.championship_won
FROM season_constructor_standing scs
JOIN constructor c ON scs.constructor_id = c.id
WHERE scs.year = ?
ORDER BY scs.position_number ASC
LIMIT 20;`;

      return {
        matched: true,
        title: `${extractedYear} World Constructors Championship Standings`,
        explanation: `Final official World Constructors Championship classification for the ${extractedYear} Formula 1 season.`,
        sql,
        params: [extractedYear],
        category: 'championships',
        chartType: 'bar'
      };
    }

    const sql = `SELECT sds.position_number AS pos, d.name AS driver,
       sds.points, sds.championship_won
FROM season_driver_standing sds
JOIN driver d ON sds.driver_id = d.id
WHERE sds.year = ?
ORDER BY sds.position_number ASC
LIMIT 20;`;

    return {
      matched: true,
      title: `${extractedYear} World Drivers Championship Standings`,
      explanation: `Final official World Drivers Championship classification for the ${extractedYear} Formula 1 season.`,
      sql,
      params: [extractedYear],
      category: 'championships',
      chartType: 'bar'
    };
  }

  // Case F: Circuit Only
  if (matchedCircuit) {
    const effectiveIntent: QueryIntent = intent === 'poles' || intent === 'podiums' ? intent : 'wins';
    const { filter: positionFilter, label: metricLabel } = buildPositionClause(effectiveIntent);
    const metricAlias = effectiveIntent === 'poles' ? 'poles' : effectiveIntent === 'podiums' ? 'podiums' : 'wins';

    const sql = `SELECT d.name AS driver, COUNT(*) AS ${metricAlias}
FROM race_result rr
JOIN race r ON rr.race_id = r.id
JOIN driver d ON rr.driver_id = d.id
WHERE r.circuit_id = ?${positionFilter}
GROUP BY d.id, d.name
ORDER BY ${metricAlias} DESC, d.name ASC
LIMIT 10;`;

    return {
      matched: true,
      title: `All-Time ${metricAlias.toUpperCase()} Leaders at ${matchedCircuit.name}`,
      explanation: `All-time Grand Prix ${metricLabel} leaders at ${matchedCircuit.name}.`,
      sql,
      params: [matchedCircuit.id],
      category: 'circuits',
      chartType: 'bar'
    };
  }

  // Case F2: Decade Only
  if (decadeStart !== null && decadeEnd !== null) {
    const effectiveIntent: QueryIntent = intent === 'poles' || intent === 'podiums' ? intent : 'wins';
    const { filter: positionFilter, label: metricLabel } = buildPositionClause(effectiveIntent);
    const metricAlias = effectiveIntent === 'poles' ? 'poles' : effectiveIntent === 'podiums' ? 'podiums' : 'wins';

    const sql = `SELECT d.name AS driver, COUNT(*) AS ${metricAlias}
FROM race_result rr
JOIN race r ON rr.race_id = r.id
JOIN driver d ON rr.driver_id = d.id
WHERE r.year BETWEEN ? AND ?${positionFilter}
GROUP BY d.id, d.name
ORDER BY ${metricAlias} DESC, d.name ASC
LIMIT 10;`;

    return {
      matched: true,
      title: `Most Grand Prix ${metricAlias.toUpperCase()} in the ${decadeStart}s`,
      explanation: `Leading ${metricLabel} across the ${decadeStart}–${decadeEnd} Formula 1 decade.`,
      sql,
      params: [decadeStart, decadeEnd],
      category: 'drivers',
      chartType: 'bar'
    };
  }

  // Case G: Constructor Only
  if (matchedConstructor) {
    const sql = `SELECT c.name, co.name AS country,
       c.total_championship_wins AS titles, c.total_race_wins AS wins,
       c.total_podiums AS podiums, c.total_pole_positions AS poles
FROM constructor c
LEFT JOIN country co ON c.country_id = co.id
WHERE c.id = ?;`;

    return {
      matched: true,
      title: `${matchedConstructor.name} Constructor Profile`,
      explanation: `Historical record and total statistics for ${matchedConstructor.name}.`,
      sql,
      params: [matchedConstructor.id],
      category: 'constructors',
      chartType: 'table'
    };
  }

  // 4. Fallback: Query not understood (explicit unrecognized response)
  return {
    matched: false,
    title: 'Query Not Understood',
    explanation:
      'Could not map this prompt to known Formula 1 drivers, constructors, circuits, or seasons. Edit the SQL directly below or try one of the suggested queries.',
    sql: '',
    params: [],
    category: 'unrecognized',
    chartType: 'table',
    suggestions: [
      'Top 10 All-Time Grand Prix Winners',
      'Lewis Hamilton wins at Silverstone',
      '2021 World Championship standings',
      'Monza all-time race winners'
    ]
  };
}
