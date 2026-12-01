import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  useQueryStates,
  parseAsString,
  parseAsInteger,
  parseAsFloat,
  parseAsBoolean,
  parseAsStringLiteral,
} from 'nuqs';
import {
  type StrategyEngineParams,
  type StrategySimulationResult,
  type StintConfig,
  DEFAULT_STRATEGY_PARAMS,
  sanitizeStrategyParams,
  normalizeStintsToTotalLaps,
  runMonteCarloStrategies,
} from '../strategyMath';
import { CIRCUIT_PRESETS } from '../StrategyParamsPanel';

function buildDefaultCustomStints(totalLaps: number): StintConfig[] {
  const first = Math.max(4, Math.round(totalLaps * 0.35));
  return [
    { compound: 'SOFT', laps: first },
    { compound: 'HARD', laps: Math.max(1, totalLaps - first) },
  ];
}

export function usePitWallState() {
  const [urlParams, setUrlParams] = useQueryStates({
    circuit: parseAsString.withDefault('silverstone'),
    laps: parseAsInteger.withDefault(DEFAULT_STRATEGY_PARAMS.totalLaps),
    pitLoss: parseAsFloat.withDefault(DEFAULT_STRATEGY_PARAMS.pitLossSec),
    fuelPen: parseAsFloat.withDefault(DEFAULT_STRATEGY_PARAMS.fuelPenaltyPerLapSec),
    softDeg: parseAsFloat.withDefault(DEFAULT_STRATEGY_PARAMS.softDegPerLapSec),
    medDeg: parseAsFloat.withDefault(DEFAULT_STRATEGY_PARAMS.mediumDegPerLapSec),
    hardDeg: parseAsFloat.withDefault(DEFAULT_STRATEGY_PARAMS.hardDegPerLapSec),
    scProb: parseAsInteger.withDefault(DEFAULT_STRATEGY_PARAMS.safetyCarProbPct),
    seed: parseAsInteger.withDefault(DEFAULT_STRATEGY_PARAMS.seed),
    tempC: parseAsInteger.withDefault(DEFAULT_STRATEGY_PARAMS.trackTempC),
    weather: parseAsStringLiteral(['dry', 'mixed', 'wet'] as const).withDefault(
      DEFAULT_STRATEGY_PARAMS.weather
    ),
    rainStart: parseAsInteger.withDefault(DEFAULT_STRATEGY_PARAMS.rainStartLap),
    rainEnd: parseAsInteger.withDefault(DEFAULT_STRATEGY_PARAMS.rainEndLap),
    traffic: parseAsBoolean.withDefault(DEFAULT_STRATEGY_PARAMS.trafficPenalty),
  });

  const activePreset = useMemo(() => {
    return CIRCUIT_PRESETS.find((c) => c.id === urlParams.circuit) || CIRCUIT_PRESETS[2];
  }, [urlParams.circuit]);

  const currentParams: StrategyEngineParams = useMemo(() => {
    return sanitizeStrategyParams({
      totalLaps: urlParams.laps,
      baseLapTimeSec: activePreset.baseLapTimeSec,
      pitLossSec: urlParams.pitLoss,
      fuelPenaltyPerLapSec: urlParams.fuelPen,
      softDegPerLapSec: urlParams.softDeg,
      mediumDegPerLapSec: urlParams.medDeg,
      hardDegPerLapSec: urlParams.hardDeg,
      safetyCarProbPct: urlParams.scProb,
      seed: urlParams.seed,
      iterations: 1000,
      trackTempC: urlParams.tempC,
      weather: urlParams.weather,
      rainStartLap: urlParams.rainStart,
      rainEndLap: urlParams.rainEnd,
      trafficPenalty: urlParams.traffic,
    });
  }, [urlParams, activePreset]);

  const [customStints, setCustomStints] = useState<StintConfig[]>(() =>
    buildDefaultCustomStints(currentParams.totalLaps)
  );

  const normalizedCustomStints = useMemo(
    () => normalizeStintsToTotalLaps(customStints, currentParams.totalLaps),
    [customStints, currentParams.totalLaps]
  );

  const [result, setResult] = useState<StrategySimulationResult>(() =>
    runMonteCarloStrategies(currentParams, normalizedCustomStints)
  );
  const [isSimulating, setIsSimulating] = useState(false);

  const workerRef = useRef<Worker | null>(null);
  const latestRequestIdRef = useRef<number>(0);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dispatchSimulation = useCallback(
    (params: StrategyEngineParams, stints: StintConfig[]) => {
      const reqId = ++latestRequestIdRef.current;
      setIsSimulating(true);

      if (typeof Worker === 'undefined') {
        const syncRes = runMonteCarloStrategies(params, stints);
        setResult(syncRes);
        setIsSimulating(false);
        return;
      }

      try {
        if (!workerRef.current) {
          workerRef.current = new Worker(new URL('../strategyWorker.ts', import.meta.url), {
            type: 'module',
          });

          workerRef.current.onmessage = (event) => {
            const data = event.data;
            if (data && 'requestId' in data && data.requestId === latestRequestIdRef.current) {
              if ('result' in data && data.result) {
                setResult(data.result);
              }
              setIsSimulating(false);
            }
          };

          workerRef.current.onerror = () => {
            setIsSimulating(false);
          };
        }

        workerRef.current.postMessage({ requestId: reqId, params, customStints: stints });
      } catch {
        const syncRes = runMonteCarloStrategies(params, stints);
        setResult(syncRes);
        setIsSimulating(false);
      }
    },
    []
  );

  useEffect(() => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      dispatchSimulation(currentParams, normalizedCustomStints);
    }, 120);

    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, [currentParams, normalizedCustomStints, dispatchSimulation]);

  useEffect(() => {
    return () => {
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, []);

  const handleCircuitChange = useCallback(
    (circuitId: string) => {
      const c = CIRCUIT_PRESETS.find((cp) => cp.id === circuitId) || CIRCUIT_PRESETS[2];
      setUrlParams({
        circuit: c.id,
        laps: c.laps,
        pitLoss: c.pitLossSec,
        scProb: c.scProbPct,
        tempC: c.defaultTempC,
      });
    },
    [setUrlParams]
  );

  const handleParamChange = useCallback(
    <K extends keyof StrategyEngineParams>(key: K, val: StrategyEngineParams[K]) => {
      if (key === 'totalLaps') setUrlParams({ laps: val as number });
      else if (key === 'pitLossSec') setUrlParams({ pitLoss: val as number });
      else if (key === 'fuelPenaltyPerLapSec') setUrlParams({ fuelPen: val as number });
      else if (key === 'softDegPerLapSec') setUrlParams({ softDeg: val as number });
      else if (key === 'mediumDegPerLapSec') setUrlParams({ medDeg: val as number });
      else if (key === 'hardDegPerLapSec') setUrlParams({ hardDeg: val as number });
      else if (key === 'safetyCarProbPct') setUrlParams({ scProb: val as number });
      else if (key === 'seed') setUrlParams({ seed: val as number });
      else if (key === 'trackTempC') setUrlParams({ tempC: val as number });
      else if (key === 'weather') setUrlParams({ weather: val as 'dry' | 'mixed' | 'wet' });
      else if (key === 'rainStartLap') setUrlParams({ rainStart: val as number });
      else if (key === 'rainEndLap') setUrlParams({ rainEnd: val as number });
      else if (key === 'trafficPenalty') setUrlParams({ traffic: val as boolean });
    },
    [setUrlParams]
  );

  const handleResetDefaults = useCallback(() => {
    setUrlParams({
      circuit: 'silverstone',
      laps: DEFAULT_STRATEGY_PARAMS.totalLaps,
      pitLoss: DEFAULT_STRATEGY_PARAMS.pitLossSec,
      fuelPen: DEFAULT_STRATEGY_PARAMS.fuelPenaltyPerLapSec,
      softDeg: DEFAULT_STRATEGY_PARAMS.softDegPerLapSec,
      medDeg: DEFAULT_STRATEGY_PARAMS.mediumDegPerLapSec,
      hardDeg: DEFAULT_STRATEGY_PARAMS.hardDegPerLapSec,
      scProb: DEFAULT_STRATEGY_PARAMS.safetyCarProbPct,
      seed: DEFAULT_STRATEGY_PARAMS.seed,
      tempC: DEFAULT_STRATEGY_PARAMS.trackTempC,
      weather: DEFAULT_STRATEGY_PARAMS.weather,
      rainStart: DEFAULT_STRATEGY_PARAMS.rainStartLap,
      rainEnd: DEFAULT_STRATEGY_PARAMS.rainEndLap,
      traffic: DEFAULT_STRATEGY_PARAMS.trafficPenalty,
    });
    setCustomStints(buildDefaultCustomStints(DEFAULT_STRATEGY_PARAMS.totalLaps));
  }, [setUrlParams]);

  const handleRerollSeed = useCallback(() => {
    const newSeed = Math.floor(Math.random() * 100000);
    setUrlParams({ seed: newSeed });
  }, [setUrlParams]);

  return {
    circuit: urlParams.circuit,
    activePreset,
    currentParams,
    customStints: normalizedCustomStints,
    setCustomStints,
    result,
    isSimulating,
    handleCircuitChange,
    handleParamChange,
    handleResetDefaults,
    handleRerollSeed,
  };
}
