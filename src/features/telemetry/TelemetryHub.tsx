import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useQueryStates, parseAsString, parseAsBoolean, parseAsStringLiteral } from 'nuqs';
import { useCircuitGeometry } from '../circuits/circuitGeometryClient';
import type { TelemetryShowdown, StrategySessionData } from '../../types/telemetry';
import { GhostLapViewer3D, type PlaybackHandle } from './components/GhostLapViewer3D';
import { TelemetryTraceChart } from './components/TelemetryTraceChart';
import { TransportControls } from './components/TransportControls';
import { LiveTelemetryGauges } from './components/LiveTelemetryGauges';
import { StrategyAnalytics } from './components/StrategyAnalytics';
import { TimingTower } from './components/TimingTower';
import { LiveSessionLoader } from './components/LiveSessionLoader';
import {
  TelemetryCustomizerBar,
  type CameraMode,
  type TrackRibbonMode,
  type SpeedUnit,
  type TelemetryChannelVisibility,
} from './components/TelemetryCustomizerBar';
import { usePageMeta } from '../../hooks/usePageMeta';
import { ExperimentalBadge } from '../../components/ui/ExperimentalBadge';
import { CopyShareLinkButton } from '../../components/ui/CopyShareLinkButton';
import {
  fetchTelemetryCatalog,
  getVisibleTelemetryPacks,
  fetchTelemetryPack,
} from './telemetryPackClient';
import type { TelemetryCatalogItem, ValidatedTelemetryPack } from './telemetryPackSchema';

type TelemetryViewTab = 'ghost_replay' | 'timing_tower' | 'strategy_pace';

const FALLBACK_OVAL_COORDS: [number, number, number][] = [
  [0, 0, 0],
  [4, 0.5, 0],
  [7, 1.2, 3],
  [5, 1.5, 6],
  [1, 0.8, 7],
  [-4, 0.2, 5],
  [-8, 0, 2],
  [-6, 0.2, -3],
  [0, 0, 0],
];

const ALLOWED_SPEED_STRINGS = ['0.25', '0.5', '1', '1.5', '2', '4'] as const;
type SpeedLiteral = (typeof ALLOWED_SPEED_STRINGS)[number];

const SHORT_CIRCUIT_LABELS: Record<string, string> = {
  silverstone: 'Silverstone',
  monaco: 'Monaco',
  'spa-francorchamps': 'Spa',
  monza: 'Monza',
  interlagos: 'Interlagos',
  madring: 'Madrid 2026',
  madrid: 'Madrid 2026',
  austin: 'Austin',
  'mexico-city': 'Mexico City',
};

function formatShortCircuitLabel(circuitId: string, circuitName: string): string {
  const mapped = SHORT_CIRCUIT_LABELS[circuitId.toLowerCase()];
  if (mapped) return mapped;
  return circuitName
    .replace(
      /^(Autódromo Nazionale|Autodromo Nazionale|Autódromo José Carlos Pace|Autódromo de|Autódromo|Circuit de la|Circuit de|Circuit of the|Circuito de)\s+/i,
      ''
    )
    .replace(/\s+(International\s+Circuit|Street\s+Circuit|Circuit)$/i, '')
    .trim();
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable ||
    Boolean(target.closest('.cm-editor'))
  );
}

export const TelemetryHub: React.FC = () => {
  const { slug: routeSlug } = useParams<{ slug?: string }>();
  const navigate = useNavigate();

  // URL state with nuqs
  const [urlParams, setUrlParams] = useQueryStates({
    pack: parseAsString,
    labs: parseAsBoolean.withDefault(false),
    speed: parseAsStringLiteral(ALLOWED_SPEED_STRINGS).withDefault('1'),
    cam: parseAsStringLiteral(['overview', 'chase_a', 'chase_b', 'split', 'free'] as const).withDefault('overview'),
    trackMode: parseAsStringLiteral(['sectors', 'dominance', 'speed', 'elevation'] as const).withDefault('sectors'),
    units: parseAsStringLiteral(['kmh', 'mph'] as const).withDefault('kmh'),
  });

  const activeSlug = routeSlug || urlParams.pack || 'silverstone-2024-ham-vs-ver';
  const isDirectlyLinkedToSim = Boolean(
    activeSlug && (activeSlug.includes('sim') || activeSlug.includes('2026'))
  );

  const includeExperimental = urlParams.labs || isDirectlyLinkedToSim;

  const [activeTab, setActiveTab] = useState<TelemetryViewTab>('ghost_replay');
  const [playbackTime, setPlaybackTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [loop, setLoop] = useState<boolean>(false);
  const [scrubProgress, setScrubProgress] = useState<number | null>(null);
  const [customPack, setCustomPack] = useState<ValidatedTelemetryPack | null>(null);

  // Local workspace customizer states
  const [elevationExaggeration, setElevationExaggeration] = useState<number>(2);
  const [showCorners, setShowCorners] = useState<boolean>(true);
  const [visibleChannels, setVisibleChannels] = useState<TelemetryChannelVisibility>({
    speed: true,
    delta: true,
    pedals: true,
    gear: true,
  });
  const [customColors, setCustomColors] = useState<{ a?: string; b?: string }>({});

  // Load telemetry catalog
  const { data: indexList } = useQuery<TelemetryCatalogItem[]>({
    queryKey: ['telemetry-pack-catalog'],
    queryFn: fetchTelemetryCatalog,
  });

  const visiblePacks = useMemo(() => {
    return getVisibleTelemetryPacks(indexList || [], includeExperimental);
  }, [indexList, includeExperimental]);

  // Load active showdown telemetry pack (Tier 1 Precomputed Offline Data)
  const {
    data: showdown,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<TelemetryShowdown>({
    queryKey: ['telemetry-pack', activeSlug],
    queryFn: async () => {
      const pack = await fetchTelemetryPack(activeSlug);
      return pack as unknown as TelemetryShowdown;
    },
    enabled: Boolean(activeSlug),
  });

  const isExperimentalActive = Boolean(
    activeSlug.includes('sim') ||
      activeSlug.includes('2026') ||
      showdown?.provenance === 'experimental_simulation'
  );

  // Load strategy dataset
  const { data: strategyData } = useQuery<StrategySessionData>({
    queryKey: ['strategy_data', activeSlug],
    queryFn: async () => {
      const res = await fetch(`/data/telemetry/strategy-${activeSlug}.json`);
      if (!res.ok) throw new Error(`Failed to load strategy data: ${activeSlug}`);
      return res.json();
    },
    enabled: Boolean(activeSlug),
  });

  const activeShowdown = (customPack || showdown) as TelemetryShowdown | undefined;

  // Load authentic 3D track geometry + SRTM elevations lazily (fallback to oval only for unknown/custom openf1 circuits)
  const geometryCircuitId =
    activeShowdown?.circuitId && activeShowdown.circuitId !== 'openf1-circuit'
      ? activeShowdown.circuitId
      : null;
  const { data: circuitGeometry } = useCircuitGeometry(geometryCircuitId);

  const trackCoords = useMemo<[number, number, number][]>(() => {
    if (circuitGeometry?.coordinates && circuitGeometry.coordinates.length > 3) {
      return circuitGeometry.coordinates;
    }
    return FALLBACK_OVAL_COORDS;
  }, [circuitGeometry]);

  const maxDuration = activeShowdown
    ? Math.max(activeShowdown.driverA.lapTimeSeconds, activeShowdown.driverB.lapTimeSeconds)
    : 90.0;

  // Mutable Playback Ref for 60 FPS useFrame updates with 0 useState calls
  const playbackRef = useRef<PlaybackHandle>({
    time: 0,
    duration: maxDuration,
    isPlaying: false,
    speed: Number(urlParams.speed) || 1.0,
    loop: false,
  });

  // Reset playback state ONLY when the active pack/duration changes
  useEffect(() => {
    playbackRef.current.time = 0;
    playbackRef.current.duration = maxDuration;
    playbackRef.current.isPlaying = false;
    setPlaybackTime(0);
    setIsPlaying(false);
    setScrubProgress(null);
  }, [activeSlug, customPack?.slug, maxDuration]);

  // Update speed & loop without resetting playback progress or pausing
  useEffect(() => {
    playbackRef.current.speed = Number(urlParams.speed) || 1.0;
    playbackRef.current.loop = loop;
  }, [urlParams.speed, loop]);

  useEffect(() => {
    setCustomColors({});
  }, [activeShowdown?.slug]);

  const handlePlayPause = useCallback(() => {
    const nextState = !playbackRef.current.isPlaying;
    playbackRef.current.isPlaying = nextState;
    if (nextState && playbackRef.current.time >= maxDuration) {
      playbackRef.current.time = 0;
      setPlaybackTime(0);
    } else if (!nextState) {
      setPlaybackTime(playbackRef.current.time);
    }
    setIsPlaying(nextState);
  }, [maxDuration]);

  const handleSeek = useCallback((time: number) => {
    playbackRef.current.time = time;
    setPlaybackTime(time);
  }, []);

  const handleSpeedChange = useCallback(
    (speed: number) => {
      playbackRef.current.speed = speed;
      const candidate = String(speed);
      const speedStr = (ALLOWED_SPEED_STRINGS as readonly string[]).includes(candidate)
        ? (candidate as SpeedLiteral)
        : '1';
      setUrlParams({ speed: speedStr });
    },
    [setUrlParams]
  );

  const handleLoopToggle = useCallback(() => {
    setLoop((prev) => {
      const next = !prev;
      playbackRef.current.loop = next;
      return next;
    });
  }, []);

  const handleReset = useCallback(() => {
    playbackRef.current.time = 0;
    playbackRef.current.isPlaying = false;
    setPlaybackTime(0);
    setIsPlaying(false);
    setScrubProgress(null);
  }, []);

  // Keyboard controls guarded by isEditableTarget
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;

      if (e.code === 'Space') {
        e.preventDefault();
        handlePlayPause();
      } else if (e.code === 'KeyR') {
        e.preventDefault();
        handleReset();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handlePlayPause, handleReset]);

  const handleTimeUpdateFromCanvas = useCallback((time: number) => {
    setPlaybackTime(time);
    if (!playbackRef.current.isPlaying) {
      setIsPlaying(false);
    }
  }, []);

  const handleSelectShowdown = (newSlug: string) => {
    setCustomPack(null);
    if (routeSlug) {
      navigate(`/telemetry/${newSlug}`);
    } else {
      setUrlParams({ pack: newSlug });
    }
  };

  const handleToggleLabs = () => {
    setUrlParams({ labs: !includeExperimental });
  };

  const handleScrubProgress = useCallback((progress: number | null) => {
    setScrubProgress(progress);
  }, []);

  const handleCameraModeChange = useCallback(
    (cam: CameraMode) => {
      setUrlParams({ cam });
    },
    [setUrlParams]
  );

  const handleTrackModeChange = useCallback(
    (trackMode: TrackRibbonMode) => {
      setUrlParams({ trackMode });
    },
    [setUrlParams]
  );

  const handleSpeedUnitChange = useCallback(
    (units: SpeedUnit) => {
      setUrlParams({ units });
    },
    [setUrlParams]
  );

  const handleToggleChannel = useCallback((channel: keyof TelemetryChannelVisibility) => {
    setVisibleChannels((prev) => ({ ...prev, [channel]: !prev[channel] }));
  }, []);

  usePageMeta({
    title: activeShowdown
      ? `${activeShowdown.title} — 3D Telemetry Ghost-Lap & Strategy Analytics`
      : '3D Telemetry Ghost-Lap Replay & Strategy Analytics',
    description: activeShowdown
      ? `Compare ${activeShowdown.driverA.driverName} vs. ${activeShowdown.driverB.driverName} at ${activeShowdown.circuitName}. Interactive 3D ghost lap replay, 25 mini-sectors, and fuel-corrected tyre degradation analysis.`
      : '3D Telemetry Ghost-Lap Replay, 25-segment mini-sectors, and race pace tyre degradation modeling for Formula 1.',
    canonicalPath: `/telemetry${activeShowdown ? `/${activeShowdown.slug}` : ''}`,
  });

  const colorA = customColors.a || activeShowdown?.driverA.teamColor || '#00D2BE';
  const colorB = customColors.b || activeShowdown?.driverB.teamColor || '#3671C6';

  return (
    <div className="relative min-h-[calc(100vh-80px)] w-full bg-[#090B10] py-6 text-white">
      <div className="w-full max-w-[1920px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 flex flex-col gap-6">
        {/* Top Header & Feed Status */}
        <section className="flex flex-col gap-3 rounded-lg border border-white/10 bg-[#11151E]/95 p-5 backdrop-blur-md shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#8494AB]">
              <span className="h-2 w-2 rounded-full bg-[#E10600] animate-pulse" />
              <span className="font-semibold text-white tracking-widest uppercase">
                TELEMETRY VAULT // TIER 1 PRECOMPUTED GHOST-LAP ENGINE
              </span>
              <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-400">
                {activeShowdown?.feedAvailability === 'full' ? '● FULL TELEMETRY (200 PTS/LAP)' : '◐ PARTIAL FEED'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <CopyShareLinkButton label="Share Telemetry View" />
              <div className="flex items-center gap-1 rounded bg-black/40 p-1 border border-white/5">
                <button
                  type="button"
                  className={`rounded px-3 py-1 font-mono text-xs tracking-wider transition-colors ${
                    activeTab === 'ghost_replay'
                      ? 'bg-white/15 text-white font-bold'
                      : 'text-[#8494AB] hover:text-white'
                  }`}
                  onClick={() => setActiveTab('ghost_replay')}
                >
                  3D GHOST REPLAY
                </button>
                <button
                  type="button"
                  className={`rounded px-3 py-1 font-mono text-xs tracking-wider transition-colors ${
                    activeTab === 'timing_tower'
                      ? 'bg-white/15 text-white font-bold'
                      : 'text-[#8494AB] hover:text-white'
                  }`}
                  onClick={() => setActiveTab('timing_tower')}
                >
                  TIMING TOWER
                </button>
                <button
                  type="button"
                  className={`rounded px-3 py-1 font-mono text-xs tracking-wider transition-colors ${
                    activeTab === 'strategy_pace'
                      ? 'bg-white/15 text-white font-bold'
                      : 'text-[#8494AB] hover:text-white'
                  }`}
                  onClick={() => setActiveTab('strategy_pace')}
                >
                  STRATEGY &amp; STINTS
                </button>
              </div>
            </div>
          </div>

          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-wide text-white">
              {activeShowdown?.title || '3D TELEMETRY GHOST-LAP REPLAY'}
            </h1>
            <p className="font-mono text-xs tracking-wider text-[#8494AB] mt-0.5">
              {activeShowdown?.subtitle || 'SECTOR-ANCHORED MULTI-CHANNEL TELEMETRY BENCHMARK'}
            </p>
          </div>

          {/* Showdown Selector Pills & Labs Toggle */}
          <div className="flex flex-col gap-2.5 pt-2 border-t border-white/5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#8494AB]">
                SELECT TELEMETRY SHOWDOWN ({visiblePacks.length} AVAILABLE):
              </span>
              <button
                type="button"
                onClick={handleToggleLabs}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-mono font-bold tracking-wider uppercase transition-colors ${
                  includeExperimental
                    ? 'border-[#EAB308]/60 bg-[#EAB308]/20 text-[#FACC15]'
                    : 'border-white/10 bg-white/5 text-[#8494AB] hover:text-white hover:bg-white/10'
                }`}
                aria-pressed={includeExperimental}
              >
                <span>{includeExperimental ? '✓ EXPERIMENTAL LABS INCLUDED' : '+ INCLUDE EXPERIMENTAL LABS'}</span>
              </button>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              {visiblePacks.map((item) => {
                const isSelected = !customPack && item.slug === activeSlug;
                return (
                  <button
                    key={item.slug}
                    type="button"
                    className={`flex items-center gap-2 whitespace-nowrap rounded px-3 py-1.5 font-mono text-xs transition-all ${
                      isSelected
                        ? 'bg-white/15 text-white font-bold ring-1 ring-white/30'
                        : 'bg-white/[0.03] text-[#8494AB] hover:bg-white/[0.08] hover:text-white border border-white/5'
                    }`}
                    onClick={() => handleSelectShowdown(item.slug)}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: item.driverAColor }}
                    />
                    <span>{item.driverACode} vs {item.driverBCode}</span>
                    <span className="text-[10px] text-neutral-400">
                      {formatShortCircuitLabel(item.circuitId, item.circuitName)}
                    </span>
                    {item.provenance === 'experimental_simulation' && <ExperimentalBadge compact />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* On-Demand OpenF1 Session Loader */}
          <LiveSessionLoader onPackLoaded={(pack) => setCustomPack(pack)} />
        </section>

        {/* Amber Quarantine Disclaimer Banner when active showdown is experimental */}
        {isExperimentalActive && (
          <div>
            <ExperimentalBadge
              label="EXPERIMENTAL // SIMULATION"
              disclaimer="Theoretical 2026 active aero & manual override simulation for the Circuito de Madrid. Not official FIA or verified historical telemetry."
            />
          </div>
        )}

        {isError && !customPack ? (
          <div className="flex min-h-64 w-full flex-col items-center justify-center gap-4 rounded-lg border border-[#E10600]/40 bg-[#11151E] p-6 text-center">
            <span className="font-mono text-xs uppercase tracking-widest text-[#E10600] font-bold">
              TELEMETRY PACK UNAVAILABLE ({activeSlug})
            </span>
            <p className="font-mono text-xs text-[#8494AB] max-w-md">
              {error instanceof Error ? error.message : 'Unable to load the requested telemetry showdown pack.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => refetch()}
                className="rounded border border-white/15 bg-white/5 px-4 py-2 font-mono text-xs font-bold uppercase tracking-wider text-white hover:bg-white/10 transition-colors"
              >
                Retry Fetch
              </button>
              <button
                type="button"
                onClick={() => navigate('/telemetry/silverstone-2024-ham-vs-ver')}
                className="rounded border border-[#E10600]/50 bg-[#E10600]/20 px-4 py-2 font-mono text-xs font-bold uppercase tracking-wider text-white hover:bg-[#E10600]/30 transition-colors"
              >
                Return to Default Showdown
              </button>
            </div>
          </div>
        ) : isLoading || !activeShowdown ? (
          <div className="flex h-64 w-full flex-col items-center justify-center rounded-lg border border-white/10 bg-[#11151E] p-6 text-center">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#E10600] border-t-transparent mb-3" />
            <span className="font-mono text-xs uppercase tracking-widest text-[#8494AB]">
              STREAMING PRECOMPUTED TELEMETRY CHANNELS...
            </span>
          </div>
        ) : (
          <>
            {activeTab === 'ghost_replay' ? (
              <div className="flex flex-col gap-5 w-full">
                {/* Interactive Customizer Bar */}
                <TelemetryCustomizerBar
                  cameraMode={urlParams.cam}
                  onCameraModeChange={handleCameraModeChange}
                  trackMode={urlParams.trackMode}
                  onTrackModeChange={handleTrackModeChange}
                  elevationExaggeration={elevationExaggeration}
                  onElevationExaggerationChange={setElevationExaggeration}
                  showCorners={showCorners}
                  onToggleCorners={() => setShowCorners((c) => !c)}
                  speedUnit={urlParams.units}
                  onSpeedUnitChange={handleSpeedUnitChange}
                  visibleChannels={visibleChannels}
                  onToggleChannel={handleToggleChannel}
                  driverACode={activeShowdown.driverA.driverCode}
                  driverBCode={activeShowdown.driverB.driverCode}
                  colorA={colorA}
                  colorB={colorB}
                  defaultColorA={activeShowdown.driverA.teamColor}
                  defaultColorB={activeShowdown.driverB.teamColor}
                  onColorAChange={(hex) => setCustomColors((prev) => ({ ...prev, a: hex }))}
                  onColorBChange={(hex) => setCustomColors((prev) => ({ ...prev, b: hex }))}
                  onResetColors={() => setCustomColors({})}
                />

                {/* 3D Track Ghost Replay Canvas */}
                <GhostLapViewer3D
                  showdown={activeShowdown}
                  trackCoordinates={trackCoords}
                  playbackRef={playbackRef}
                  currentTime={playbackTime}
                  isPlaying={isPlaying}
                  scrubProgress={scrubProgress}
                  onTimeUpdate={handleTimeUpdateFromCanvas}
                  cameraMode={urlParams.cam}
                  trackMode={urlParams.trackMode}
                  elevationExaggeration={elevationExaggeration}
                  showCorners={showCorners}
                  colorAOverride={colorA}
                  colorBOverride={colorB}
                />

                {/* Transport Controls Bar */}
                <TransportControls
                  playbackRef={playbackRef}
                  currentTime={playbackTime}
                  duration={maxDuration}
                  isPlaying={isPlaying}
                  loop={loop}
                  circuitId={activeShowdown.circuitId}
                  sectorBoundaries={activeShowdown.sectorBoundaries}
                  onPlayPauseToggle={handlePlayPause}
                  onSeek={handleSeek}
                  onSpeedChange={handleSpeedChange}
                  onLoopToggle={handleLoopToggle}
                  onReset={handleReset}
                />

                {/* Live Digital Telemetry Gauges */}
                <LiveTelemetryGauges
                  showdown={activeShowdown}
                  currentTime={playbackTime}
                  speedUnit={urlParams.units}
                  colorA={colorA}
                  colorB={colorB}
                />

                {/* 4-Channel Synchronized Telemetry Traces with Bidirectional Scrub */}
                <TelemetryTraceChart
                  showdown={activeShowdown}
                  currentTime={playbackTime}
                  duration={maxDuration}
                  onSeek={handleSeek}
                  onScrubProgress={handleScrubProgress}
                  speedUnit={urlParams.units}
                  visibleChannels={visibleChannels}
                  showCorners={showCorners}
                  colorA={colorA}
                  colorB={colorB}
                />
              </div>
            ) : activeTab === 'timing_tower' ? (
              <div className="w-full">
                <TimingTower />
              </div>
            ) : (
              <div className="flex flex-col gap-4 w-full">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    className="inline-flex items-center gap-2 rounded border border-[#E10600]/40 bg-[#E10600]/10 px-4 py-2 font-mono text-xs font-bold uppercase tracking-wider text-white hover:bg-[#E10600]/20 transition-colors"
                    onClick={() => navigate('/pitwall')}
                  >
                    ⚡ LAUNCH MONTE CARLO PIT WALL &amp; UNDERCUT SIMULATOR ➔
                  </button>
                </div>
                {customPack ? (
                  <div className="flex h-48 w-full items-center justify-center rounded border border-white/5 bg-[#11151E] px-6 text-center text-xs font-mono text-[#8494AB]">
                    STINT PACE &amp; TYRE DEGRADATION DATA UNAVAILABLE FOR CUSTOM LIVE OPENF1 PACKS
                  </div>
                ) : strategyData ? (
                  <StrategyAnalytics
                    strategyData={strategyData}
                    circuitName={activeShowdown.circuitName}
                    showdown={activeShowdown}
                  />
                ) : (
                  <div className="flex h-48 w-full items-center justify-center rounded border border-white/5 bg-[#11151E] text-xs font-mono text-[#8494AB]">
                    NO STINT PACE DATA FOR THIS SHOWDOWN
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default TelemetryHub;
