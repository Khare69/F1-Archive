import {
  runMonteCarloStrategies,
  sanitizeStrategyParams,
  type StintConfig,
  type StrategyEngineParams,
  type StrategySimulationResult,
} from './strategyMath';

export interface StrategyWorkerDispatchMessage {
  requestId: number;
  params: Partial<StrategyEngineParams>;
  customStints?: StintConfig[];
}

export interface StrategyWorkerSuccessMessage {
  requestId: number;
  result: StrategySimulationResult;
  computeTimeMs: number;
}

export interface StrategyWorkerErrorMessage {
  requestId: number;
  error: string;
}

export type WorkerInMessage = StrategyWorkerDispatchMessage;

export type WorkerOutMessage =
  | StrategyWorkerSuccessMessage
  | StrategyWorkerErrorMessage;

self.onmessage = (event: MessageEvent<WorkerInMessage>) => {
  const data = event.data;
  if (!data) return;

  if ('requestId' in data && 'params' in data && data.params) {
    const { requestId, params, customStints } = data;
    try {
      const sanitized = sanitizeStrategyParams(params);
      const result = runMonteCarloStrategies(sanitized, customStints);
      self.postMessage({
        requestId,
        result,
        computeTimeMs: result.computeTimeMs,
      } as StrategyWorkerSuccessMessage);
    } catch (err: unknown) {
      console.error('[StrategyWorker] Simulation failed for request', requestId, err);
      self.postMessage({
        requestId,
        error: err instanceof Error ? err.message : String(err),
      } as StrategyWorkerErrorMessage);
    }
  }
};
