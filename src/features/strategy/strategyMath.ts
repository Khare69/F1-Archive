/**
 * F1 // ARCHIVE — Pure Deterministic Strategy Mathematics Engine
 * Uses Mulberry32 seeded PRNG for 100% reproducible Monte Carlo simulations.
 * Models compound offsets, thermal track degradation, wet/mixed weather transitions,
 * fuel burn relief, Safety Car cheap stops, rejoining traffic penalties, and custom stints.
 */

export type TyreCompound = 'SOFT' | 'MEDIUM' | 'HARD' | 'INTER' | 'WET';
export type WeatherProfile = 'dry' | 'mixed' | 'wet';

export interface StrategyEngineParams {
  totalLaps: number;            // clamped [10, 85]
  baseLapTimeSec: number;       // clamped [55, 130]
  pitLossSec: number;           // clamped [14, 35]
  fuelPenaltyPerLapSec: number; // clamped [0, 0.15]
  softDegPerLapSec: number;     // clamped [0.01, 0.50]
  mediumDegPerLapSec: number;   // clamped [0.005, 0.35]
  hardDegPerLapSec: number;     // clamped [0.002, 0.25]
  safetyCarProbPct: number;     // clamped [0, 100]
  iterations: number;           // clamped [100, 5000]
  seed: number;                 // uint32 deterministic PRNG seed
  trackTempC: number;           // clamped [15, 60] (neutral at 34°C)
  weather: WeatherProfile;      // 'dry' | 'mixed' | 'wet'
  rainStartLap: number;         // clamped [1, totalLaps]
  rainEndLap: number;           // clamped [rainStartLap, totalLaps]
  trafficPenalty: boolean;      // adds +1.6s out-lap traffic penalty on green-flag stops
}

export const DEFAULT_STRATEGY_PARAMS: StrategyEngineParams = {
  totalLaps: 52,
  baseLapTimeSec: 88.5,
  pitLossSec: 21.5,
  fuelPenaltyPerLapSec: 0.035,
  softDegPerLapSec: 0.095,
  mediumDegPerLapSec: 0.055,
  hardDegPerLapSec: 0.032,
  safetyCarProbPct: 35,
  iterations: 1000,
  seed: 42,
  trackTempC: 34,
  weather: 'dry',
  rainStartLap: 18,
  rainEndLap: 36,
  trafficPenalty: false,
};

export interface StintConfig {
  compound: TyreCompound;
  laps: number;
}

export interface StrategyArchetypeResult {
  id: string;
  name: string;
  color: string;
  stintsSummary: string;
  compoundSequence: TyreCompound[];
  stops: number;
  baseTotalTimeSec: number;
  p10Sec: number;
  p50Sec: number;
  p90Sec: number;
  winRatePct: number;
  wins: number;
  lapByLapPaceSec: number[];
}

export interface CustomStrategyComparison extends StrategyArchetypeResult {
  deltaVsOptimalSec: number;
  stints: StintConfig[];
}

export interface StrategySimulationResult {
  strategies: StrategyArchetypeResult[];
  winningStrategyId: string;
  iterations: number;
  seed: number;
  computeTimeMs: number;
  customStrategy?: CustomStrategyComparison;
}

export interface UndercutDeltaSummary {
  lapGainOnFreshTyreSec: number;
  outLapDeltaSec: number;
  netTwoLapGainSec: number;
  recommendedWindow: [number, number];
}

/**
 * Creates a fast 32-bit state deterministic PRNG generator.
 */
export function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Validates and clamps input parameters to safe, realistic Formula 1 bounds.
 */
export function sanitizeStrategyParams(
  raw?: Partial<StrategyEngineParams>
): StrategyEngineParams {
  const clamp = (val: unknown, min: number, max: number, fallback: number): number => {
    if (typeof val !== 'number' || !Number.isFinite(val) || Number.isNaN(val)) return fallback;
    return Math.max(min, Math.min(max, val));
  };

  const seed =
    typeof raw?.seed === 'number' && Number.isFinite(raw.seed)
      ? raw.seed >>> 0
      : DEFAULT_STRATEGY_PARAMS.seed;

  const totalLaps = Math.round(clamp(raw?.totalLaps, 10, 85, DEFAULT_STRATEGY_PARAMS.totalLaps));
  const rawWeather = raw?.weather;
  const weather: WeatherProfile =
    rawWeather === 'mixed' || rawWeather === 'wet' || rawWeather === 'dry'
      ? rawWeather
      : DEFAULT_STRATEGY_PARAMS.weather;

  const rainStartLap = Math.round(
    clamp(raw?.rainStartLap, 1, totalLaps, Math.min(DEFAULT_STRATEGY_PARAMS.rainStartLap, totalLaps))
  );
  const rainEndLap = Math.round(
    clamp(
      raw?.rainEndLap,
      rainStartLap,
      totalLaps,
      Math.max(rainStartLap, Math.min(DEFAULT_STRATEGY_PARAMS.rainEndLap, totalLaps))
    )
  );

  return {
    totalLaps,
    baseLapTimeSec: Number(
      clamp(raw?.baseLapTimeSec, 55, 130, DEFAULT_STRATEGY_PARAMS.baseLapTimeSec).toFixed(3)
    ),
    pitLossSec: Number(
      clamp(raw?.pitLossSec, 14, 35, DEFAULT_STRATEGY_PARAMS.pitLossSec).toFixed(3)
    ),
    fuelPenaltyPerLapSec: Number(
      clamp(
        raw?.fuelPenaltyPerLapSec,
        0,
        0.15,
        DEFAULT_STRATEGY_PARAMS.fuelPenaltyPerLapSec
      ).toFixed(4)
    ),
    softDegPerLapSec: Number(
      clamp(raw?.softDegPerLapSec, 0.01, 0.5, DEFAULT_STRATEGY_PARAMS.softDegPerLapSec).toFixed(4)
    ),
    mediumDegPerLapSec: Number(
      clamp(
        raw?.mediumDegPerLapSec,
        0.005,
        0.35,
        DEFAULT_STRATEGY_PARAMS.mediumDegPerLapSec
      ).toFixed(4)
    ),
    hardDegPerLapSec: Number(
      clamp(raw?.hardDegPerLapSec, 0.002, 0.25, DEFAULT_STRATEGY_PARAMS.hardDegPerLapSec).toFixed(4)
    ),
    safetyCarProbPct: Math.round(
      clamp(raw?.safetyCarProbPct, 0, 100, DEFAULT_STRATEGY_PARAMS.safetyCarProbPct)
    ),
    iterations: Math.round(clamp(raw?.iterations, 100, 5000, DEFAULT_STRATEGY_PARAMS.iterations)),
    seed,
    trackTempC: Math.round(clamp(raw?.trackTempC, 15, 60, DEFAULT_STRATEGY_PARAMS.trackTempC)),
    weather,
    rainStartLap,
    rainEndLap,
    trafficPenalty: Boolean(raw?.trafficPenalty ?? DEFAULT_STRATEGY_PARAMS.trafficPenalty),
  };
}

function isTrackWetOnLap(raceLap: number, params: StrategyEngineParams): boolean {
  if (params.weather === 'wet') return true;
  if (params.weather === 'mixed') {
    return raceLap >= params.rainStartLap && raceLap <= params.rainEndLap;
  }
  return false;
}

/**
 * Computes deterministic lap time for a single lap within a stint.
 * Neutral baseline preserves exact dry/34C/no-traffic behavior.
 */
export function computeStintLapTime(
  lapInStint: number,
  raceLap: number,
  _totalLaps: number,
  compound: TyreCompound | string,
  params: StrategyEngineParams
): number {
  const normCompound = String(compound).toUpperCase() as TyreCompound;
  const tempC = Number.isFinite(params.trackTempC) ? params.trackTempC : 34;
  // 1.0x thermal degradation at 34C; hotter track increases thermal degradation smoothly
  const thermalMultiplier = Math.max(0.7, 1 + (tempC - 34) * 0.014);

  let compoundOffset: number;
  let degRate: number;

  if (normCompound === 'SOFT') {
    compoundOffset = -0.8;
    degRate = params.softDegPerLapSec * thermalMultiplier;
  } else if (normCompound === 'HARD') {
    compoundOffset = 0.65;
    degRate = params.hardDegPerLapSec * thermalMultiplier;
  } else if (normCompound === 'INTER') {
    compoundOffset = 2.4;
    degRate = params.mediumDegPerLapSec * 0.85 * thermalMultiplier;
  } else if (normCompound === 'WET') {
    compoundOffset = 5.2;
    degRate = params.hardDegPerLapSec * 0.65 * thermalMultiplier;
  } else {
    compoundOffset = 0;
    degRate = params.mediumDegPerLapSec * thermalMultiplier;
  }

  // Weather interaction penalty for mismatched compound vs track surface state
  const trackWet = isTrackWetOnLap(raceLap, params);
  let weatherPenalty = 0;
  if (trackWet) {
    if (normCompound === 'SOFT' || normCompound === 'MEDIUM' || normCompound === 'HARD') {
      weatherPenalty = 9.5; // Slick tyres aquaplane severely in wet conditions
    }
  } else if (normCompound === 'INTER' || normCompound === 'WET') {
    weatherPenalty = 3.8; // Treaded wet compounds overheat on a dry line
    degRate *= 1.8;
  }

  const lapsDegrading = Math.max(0, lapInStint - 1);
  const degradation = degRate * Math.pow(lapsDegrading, 1.15);
  const fuelRelief = params.fuelPenaltyPerLapSec * Math.max(0, raceLap - 1);

  return Number(
    (params.baseLapTimeSec + compoundOffset + degradation + weatherPenalty - fuelRelief).toFixed(3)
  );
}

/**
 * Estimates undercut vs overcut effectiveness based on compound offsets, tyre deg, and pit-lane delta.
 */
export function computeUndercutDelta(rawParams: Partial<StrategyEngineParams>): UndercutDeltaSummary {
  const params = sanitizeStrategyParams(rawParams);
  const lapGainOnFreshTyreSec = Number(
    (0.8 + params.softDegPerLapSec * Math.max(8, params.totalLaps * 0.25) * (1 + (params.trackTempC - 34) * 0.014)).toFixed(2)
  );
  const outLapDeltaSec = Number((params.trafficPenalty ? -1.6 : 0).toFixed(2));
  const netTwoLapGainSec = Number((lapGainOnFreshTyreSec * 1.45 + outLapDeltaSec).toFixed(2));
  const winStart = Math.max(6, Math.round(params.totalLaps * 0.28));
  const winEnd = Math.min(params.totalLaps - 4, Math.round(params.totalLaps * 0.44));
  return {
    lapGainOnFreshTyreSec,
    outLapDeltaSec,
    netTwoLapGainSec,
    recommendedWindow: [winStart, Math.max(winStart + 2, winEnd)],
  };
}

interface StrategyBlueprint {
  id: string;
  name: string;
  color: string;
  stints: StintConfig[];
}

export function normalizeStintsToTotalLaps(
  rawStints: StintConfig[],
  totalLaps: number
): StintConfig[] {
  const valid = rawStints
    .filter((s) => Number.isFinite(s.laps) && s.laps > 0)
    .slice(0, 4)
    .map((s) => ({ compound: s.compound, laps: Math.max(1, Math.round(s.laps)) }));

  if (valid.length === 0) {
    const first = Math.round(totalLaps * 0.42);
    return [
      { compound: 'MEDIUM', laps: first },
      { compound: 'HARD', laps: Math.max(1, totalLaps - first) },
    ];
  }

  let currentSum = valid.reduce((acc, s) => acc + s.laps, 0);
  const normalized = valid.map((s) => ({ ...s }));

  if (currentSum !== totalLaps) {
    // Scale proportionally first when significantly off, then adjust final stint
    if (Math.abs(currentSum - totalLaps) > normalized.length) {
      let assigned = 0;
      for (let i = 0; i < normalized.length - 1; i++) {
        const scaled = Math.max(1, Math.round((normalized[i].laps / currentSum) * totalLaps));
        const remaining = totalLaps - assigned - (normalized.length - 1 - i);
        normalized[i].laps = Math.min(scaled, Math.max(1, remaining));
        assigned += normalized[i].laps;
      }
      normalized[normalized.length - 1].laps = Math.max(1, totalLaps - assigned);
    } else {
      const last = normalized[normalized.length - 1];
      last.laps = Math.max(1, last.laps + (totalLaps - currentSum));
    }
    currentSum = normalized.reduce((acc, s) => acc + s.laps, 0);
    if (currentSum !== totalLaps) {
      normalized[normalized.length - 1].laps = Math.max(
        1,
        normalized[normalized.length - 1].laps + (totalLaps - currentSum)
      );
    }
  }

  return normalized;
}

function buildArchetypes(totalLaps: number, weather: WeatherProfile): StrategyBlueprint[] {
  const pit1 = Math.max(5, Math.round(totalLaps * 0.42));
  const pit2A = Math.max(4, Math.round(totalLaps * 0.28));
  const pit2B = Math.max(pit2A + 4, Math.round(totalLaps * 0.65));

  if (weather === 'wet') {
    return [
      {
        id: 'strat-1stop-m-h',
        name: 'Strategy A: Wet Conservative [I ➔ W]',
        color: '#22C55E',
        stints: [
          { compound: 'INTER', laps: pit1 },
          { compound: 'WET', laps: totalLaps - pit1 },
        ],
      },
      {
        id: 'strat-2stop-s-m-s',
        name: 'Strategy B: Attack Wet [I ➔ I ➔ I]',
        color: '#38BDF8',
        stints: [
          { compound: 'INTER', laps: pit2A },
          { compound: 'INTER', laps: pit2B - pit2A },
          { compound: 'INTER', laps: totalLaps - pit2B },
        ],
      },
      {
        id: 'strat-1stop-h-m',
        name: 'Strategy C: Full Wet [W ➔ I]',
        color: '#60A5FA',
        stints: [
          { compound: 'WET', laps: Math.round(totalLaps * 0.58) },
          { compound: 'INTER', laps: totalLaps - Math.round(totalLaps * 0.58) },
        ],
      },
    ];
  }

  return [
    {
      id: 'strat-1stop-m-h',
      name: 'Strategy A: 1-Stop [M ➔ H]',
      color: '#FFD700',
      stints: [
        { compound: 'MEDIUM', laps: pit1 },
        { compound: 'HARD', laps: totalLaps - pit1 },
      ],
    },
    {
      id: 'strat-2stop-s-m-s',
      name: 'Strategy B: Aggressive 2-Stop [S ➔ M ➔ S]',
      color: '#EF4444',
      stints: [
        { compound: 'SOFT', laps: pit2A },
        { compound: 'MEDIUM', laps: pit2B - pit2A },
        { compound: 'SOFT', laps: totalLaps - pit2B },
      ],
    },
    {
      id: 'strat-1stop-h-m',
      name: 'Strategy C: Reverse 1-Stop [H ➔ M]',
      color: '#F0F0F0',
      stints: [
        { compound: 'HARD', laps: Math.round(totalLaps * 0.58) },
        { compound: 'MEDIUM', laps: totalLaps - Math.round(totalLaps * 0.58) },
      ],
    },
  ];
}

function buildDeterministicPace(
  blueprint: StrategyBlueprint,
  params: StrategyEngineParams
): { strat: StrategyBlueprint; laps: number[]; stops: number; baseTime: number } {
  const laps: number[] = [];
  let raceLap = 1;
  for (let stintIdx = 0; stintIdx < blueprint.stints.length; stintIdx++) {
    const stint = blueprint.stints[stintIdx];
    for (let sLap = 1; sLap <= stint.laps; sLap++) {
      let lapTime = computeStintLapTime(sLap, raceLap, params.totalLaps, stint.compound, params);
      if (params.trafficPenalty && stintIdx > 0 && sLap === 1) {
        lapTime += 1.6;
      }
      laps.push(Number(lapTime.toFixed(3)));
      raceLap++;
    }
  }
  const stops = blueprint.stints.length - 1;
  const baseTime = laps.reduce((a, b) => a + b, 0) + stops * params.pitLossSec;
  return {
    strat: blueprint,
    laps,
    stops,
    baseTime: Number(baseTime.toFixed(3)),
  };
}

function simulateSingleStrategyIteration(
  dp: { strat: StrategyBlueprint; laps: number[] },
  params: StrategyEngineParams,
  scLap: number,
  prng: () => number
): number {
  let totalTime = 0;
  let currentLap = 1;

  for (let stintIdx = 0; stintIdx < dp.strat.stints.length; stintIdx++) {
    const stint = dp.strat.stints[stintIdx];
    for (let l = 0; l < stint.laps; l++) {
      let lapTime = dp.laps[currentLap - 1] ?? params.baseLapTimeSec;
      const variance = (prng() - 0.5) * 0.24;
      lapTime += variance;

      if (currentLap === scLap) {
        lapTime += 8.5;
      }
      totalTime += lapTime;
      currentLap++;
    }

    if (stintIdx < dp.strat.stints.length - 1) {
      const pitLap = currentLap;
      const isScPit = scLap > 0 && Math.abs(pitLap - scLap) <= 2;
      const stopLoss = isScPit ? params.pitLossSec * 0.55 : params.pitLossSec;
      totalTime += stopLoss;
    }
  }
  return totalTime;
}

/**
 * Evaluates a user-designed custom stint plan against the current circuit parameters.
 */
export function evaluateCustomStrategy(
  rawParams: Partial<StrategyEngineParams>,
  rawStints: StintConfig[],
  optimalP50Sec: number,
  scLaps?: number[]
): CustomStrategyComparison {
  const params = sanitizeStrategyParams(rawParams);
  const stints = normalizeStintsToTotalLaps(rawStints, params.totalLaps);
  const compoundTags = stints.map((s) => s.compound.charAt(0)).join(' ➔ ');
  const blueprint: StrategyBlueprint = {
    id: 'custom-user-strategy',
    name: `Your Custom Strategy [${compoundTags}]`,
    color: '#00D2FF',
    stints,
  };

  const dp = buildDeterministicPace(blueprint, params);
  const customPrng = createMulberry32(params.seed ^ 0x9e3779b9);
  const scChancePerLap = params.safetyCarProbPct / 100 / params.totalLaps;

  const times: number[] = [];
  for (let iter = 0; iter < params.iterations; iter++) {
    let scLap = scLaps ? scLaps[iter] : -1;
    if (!scLaps) {
      for (let l = 1; l <= params.totalLaps; l++) {
        if (customPrng() < scChancePerLap) {
          scLap = l;
          break;
        }
      }
    }
    times.push(simulateSingleStrategyIteration(dp, params, scLap, customPrng));
  }

  times.sort((a, b) => a - b);
  const p10Sec = Number(times[Math.floor(times.length * 0.1)].toFixed(2));
  const p50Sec = Number(times[Math.floor(times.length * 0.5)].toFixed(2));
  const p90Sec = Number(times[Math.floor(times.length * 0.9)].toFixed(2));
  const stintsSummary = stints.map((s) => `${s.compound.charAt(0)} (${s.laps}L)`).join(' ➔ ');

  return {
    id: blueprint.id,
    name: blueprint.name,
    color: blueprint.color,
    stintsSummary,
    compoundSequence: stints.map((s) => s.compound),
    stops: dp.stops,
    baseTotalTimeSec: dp.baseTime,
    p10Sec,
    p50Sec,
    p90Sec,
    winRatePct: 0,
    wins: 0,
    lapByLapPaceSec: dp.laps,
    deltaVsOptimalSec: Number((p50Sec - optimalP50Sec).toFixed(2)),
    stints,
  };
}

/**
 * Runs deterministic Monte Carlo strategy simulations with Mulberry32 PRNG.
 */
export function runMonteCarloStrategies(
  rawParams: Partial<StrategyEngineParams>,
  customStints?: StintConfig[]
): StrategySimulationResult {
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const params = sanitizeStrategyParams(rawParams);
  const prng = createMulberry32(params.seed);
  const archetypes = buildArchetypes(params.totalLaps, params.weather);

  const deterministicPace = archetypes.map((strat) => buildDeterministicPace(strat, params));
  const winCounts = new Array(archetypes.length).fill(0);
  const finishTimes: number[][] = archetypes.map(() => []);
  const scLaps: number[] = [];

  const scChancePerLap = params.safetyCarProbPct / 100 / params.totalLaps;

  for (let iter = 0; iter < params.iterations; iter++) {
    let scLap = -1;
    for (let l = 1; l <= params.totalLaps; l++) {
      if (prng() < scChancePerLap) {
        scLap = l;
        break;
      }
    }
    scLaps.push(scLap);

    let minTime = Infinity;
    let winningIndex = 0;

    for (let sIdx = 0; sIdx < deterministicPace.length; sIdx++) {
      const totalTime = simulateSingleStrategyIteration(deterministicPace[sIdx], params, scLap, prng);
      finishTimes[sIdx].push(totalTime);
      if (totalTime < minTime) {
        minTime = totalTime;
        winningIndex = sIdx;
      }
    }

    winCounts[winningIndex]++;
  }

  const results: StrategyArchetypeResult[] = deterministicPace.map((dp, sIdx) => {
    const times = finishTimes[sIdx].slice().sort((a, b) => a - b);
    const p10Idx = Math.floor(times.length * 0.1);
    const p50Idx = Math.floor(times.length * 0.5);
    const p90Idx = Math.floor(times.length * 0.9);

    const winRate = Number(((winCounts[sIdx] / params.iterations) * 100).toFixed(1));
    const compounds = dp.strat.stints.map((s) => s.compound);
    const stintsSummary = dp.strat.stints
      .map((s) => `${s.compound.charAt(0)} (${s.laps}L)`)
      .join(' ➔ ');

    return {
      id: dp.strat.id,
      name: dp.strat.name,
      color: dp.strat.color,
      stintsSummary,
      compoundSequence: compounds,
      stops: dp.stops,
      baseTotalTimeSec: dp.baseTime,
      p10Sec: Number(times[p10Idx].toFixed(2)),
      p50Sec: Number(times[p50Idx].toFixed(2)),
      p90Sec: Number(times[p90Idx].toFixed(2)),
      winRatePct: winRate,
      wins: winCounts[sIdx],
      lapByLapPaceSec: dp.laps,
    };
  });

  const sumRates = results.reduce((a, b) => a + b.winRatePct, 0);
  if (results.length > 0 && Math.abs(sumRates - 100) > 0.01) {
    const diff = Number((100 - sumRates).toFixed(1));
    results[0].winRatePct = Number((results[0].winRatePct + diff).toFixed(1));
  }

  let highestWins = -1;
  let winnerId = results[0]?.id || '';
  let optimalP50 = results[0]?.p50Sec || 0;
  for (const r of results) {
    if (r.wins > highestWins) {
      highestWins = r.wins;
      winnerId = r.id;
      optimalP50 = r.p50Sec;
    }
  }

  const customStrategy =
    customStints && customStints.length > 0
      ? evaluateCustomStrategy(params, customStints, optimalP50, scLaps)
      : undefined;

  const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    strategies: results,
    winningStrategyId: winnerId,
    iterations: params.iterations,
    seed: params.seed,
    computeTimeMs: Number((endTime - startTime).toFixed(2)),
    customStrategy,
  };
}
