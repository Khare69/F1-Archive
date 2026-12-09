import React, { useState, useRef, Suspense, useCallback, useMemo, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQueryState, parseAsStringLiteral } from 'nuqs';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { CameraControls, ContactShadows } from '@react-three/drei';
import type CameraControlsImpl from 'camera-controls';
import * as THREE from 'three';
import { getTeamById } from '../../data/dataService';
import { useTeams } from '../../hooks/useArchiveData';
import { InteractiveCarModel, type PartHoverInfo } from './InteractiveCarModel';
import { CarStudioLighting } from './components/CarStudioLighting';
import { usePreferencesContext } from '../../contexts/UserPreferencesContext';
import { CanvasErrorBoundary } from './components/CanvasErrorBoundary';
import { PerfDebugCollector } from './components/PerfDebugOverlay';
import { usePageMeta } from '../../hooks/usePageMeta';
import type { ActiveAeroMode } from './components/Regulation2026Overlay';
import { getCarEraSpec, getEraChassisLabel } from './carEraRegistry';
import type { TyreCompound } from './carLiveryGenerator';
import { CarSelectorBar } from './components/CarSelectorBar';
import { CarSpecPanel } from './components/CarSpecPanel';
import { CarViewportControls } from './components/CarViewportControls';
import { CarHotspotPins } from './components/CarHotspotPins';
import { CarAnatomyPanel } from './components/CarAnatomyPanel';
import { getHotspotsForEra, type CarHotspot } from '../../data/carHotspots';
import { CopyShareLinkButton } from '../../components/ui/CopyShareLinkButton';
import { attachWebGLContextLossGuard } from '../../utils/webglDisposal';

const AutoRotateHelper: React.FC<{
  controlsRef: React.RefObject<CameraControlsImpl | null>;
  enabled: boolean;
}> = ({ controlsRef, enabled }) => {
  useFrame((_, delta) => {
    if (enabled && controlsRef.current) controlsRef.current.rotate(delta * 0.25, 0, false);
  });
  return null;
};

const CarsCanvasInvalidator: React.FC<{
  trigger: string;
  invalidateRef: React.MutableRefObject<(() => void) | null>;
}> = ({ trigger, invalidateRef }) => {
  const { invalidate } = useThree();
  useEffect(() => {
    invalidateRef.current = invalidate;
    return () => {
      invalidateRef.current = null;
    };
  }, [invalidate, invalidateRef]);

  useEffect(() => {
    invalidate();
  }, [trigger, invalidate]);

  return null;
};

const CarsWebGLGuard: React.FC<{ onLost: () => void; onRestored: () => void }> = ({
  onLost,
  onRestored,
}) => {
  const { gl } = useThree();
  useEffect(() => {
    let isUnmounted = false;
    const cleanup = attachWebGLContextLossGuard(
      gl.domElement,
      () => {
        if (!isUnmounted) onLost();
      },
      () => {
        if (!isUnmounted) onRestored();
      }
    );
    return () => {
      isUnmounted = true;
      cleanup();
    };
  }, [gl, onLost, onRestored]);
  return null;
};

export const CarsArchive: React.FC = () => {
  const { teamId } = useParams<{ teamId?: string }>();
  const navigate = useNavigate();
  const { data: teams, isLoading: teamsLoading } = useTeams();
  const { hasReducedMotion } = usePreferencesContext();

  const [eraId, setEraId] = useQueryState('era', parseAsStringLiteral([
    '1950s_front_engine', '1988_turbo', '2004_v10', '2024_ground_effect', '2026_active_aero',
  ] as const).withDefault('2024_ground_effect'));
  const [tyreCompound, setTyreCompound] = useQueryState('tyre', parseAsStringLiteral([
    'soft', 'medium', 'hard', 'inter', 'wet',
  ] as const).withDefault('soft'));

  const eraSpec = getCarEraSpec(eraId);
  const selectedTeam = getTeamById(teamId) || teams[0];
  const activeCarName = selectedTeam ? getEraChassisLabel(eraSpec, selectedTeam) : '';

  const [showAero, setShowAero] = useState(false);
  const [hoveredPart, setHoveredPart] = useState<PartHoverInfo | null>(null);
  const [activeAeroMode, setActiveAeroMode] = useState<ActiveAeroMode>('corner');
  const [isAutoRotating, setIsAutoRotating] = useState(true);
  const [isInteracting, setIsInteracting] = useState(false);
  const [showHotspots, setShowHotspots] = useState(true);
  const [selectedHotspot, setSelectedHotspot] = useState<CarHotspot | null>(null);
  const [isContextLost, setIsContextLost] = useState(false);

  const controlsRef = useRef<CameraControlsImpl | null>(null);
  const invalidateRef = useRef<(() => void) | null>(null);
  const eraHotspots = useMemo(() => getHotspotsForEra(eraSpec.id), [eraSpec.id]);

  // Clear selected anatomy hotspot when era changes so stale pins from another era don't persist
  useEffect(() => {
    setSelectedHotspot(null);
  }, [eraSpec.id]);

  const handleSelectTeam = (id: string) => {
    const params = new URLSearchParams();
    if (eraId !== '2024_ground_effect') params.set('era', eraId);
    if (tyreCompound !== 'soft') params.set('tyre', tyreCompound);
    const qs = params.toString();
    navigate(`/lab/${id}${qs ? `?${qs}` : ''}`);
  };

  const handleSelectHotspot = useCallback(
    (hotspot: CarHotspot) => {
      setSelectedHotspot(hotspot);
      if (controlsRef.current) {
        const { position: p, target: t } = hotspot.cameraTarget;
        controlsRef.current.setLookAt(p[0], p[1], p[2], t[0], t[1], t[2], !hasReducedMotion);
        invalidateRef.current?.();
      }
    },
    [hasReducedMotion]
  );

  const handleResetCamera = useCallback(() => {
    setSelectedHotspot(null);
    controlsRef.current?.setLookAt(3.6, 1.3, 3.1, 0, 0.25, 0, !hasReducedMotion);
    invalidateRef.current?.();
  }, [hasReducedMotion]);

  const handleToggleAutoRotate = () => setIsAutoRotating((prev) => !prev);

  const isAutoRotateActive =
    isAutoRotating && !isInteracting && !showAero && !hoveredPart && !hasReducedMotion;
  const needsContinuousFrames = isAutoRotateActive || showAero || isInteracting;

  usePageMeta({
    title: selectedTeam
      ? `${selectedTeam.name} (${eraSpec.yearLabel} ${eraSpec.title}) — 3D CAD Lab`
      : '3D Vehicle Evolution Lab',
    description: selectedTeam
      ? `Inspect ${selectedTeam.name} across 75+ years of F1 technical eras: ${eraSpec.title}. Interactive 3D PBR vehicle model, aerodynamics and regulations.`
      : 'Explore Formula 1 technical eras in interactive 3D.',
    canonicalPath: selectedTeam ? `/lab/${selectedTeam.id}` : '/lab',
  });

  if (!selectedTeam) {
    return (
      <div className="relative min-h-[calc(100vh-80px)] w-full bg-[#090B10] py-6 text-white">
        <div className="w-full max-w-[1920px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10">
          <div className="rounded-lg border border-white/10 bg-[#11151E] p-8 text-center font-mono text-xs text-slate-400">
            {teamsLoading ? '// INITIALIZING 3D VEHICLE LAB...' : '// NO CONSTRUCTOR TELEMETRY FOUND'}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-[calc(100vh-80px)] w-full bg-[#090B10] py-6 text-white">
      <div className="w-full max-w-[1920px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 flex flex-col gap-6">
        {/* Top Header Row */}
        <section className="flex flex-col gap-3 rounded-lg border border-white/10 bg-[#11151E] p-5 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-mono text-xs text-[#8494AB]">
              <span className="h-2 w-2 rounded-full bg-[#E10600] animate-pulse" />
              <span className="font-bold text-white uppercase tracking-wider">
                3D VEHICLE EVOLUTION LAB
              </span>
              <span className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-cyan-400">
                PBR SHADER PIPELINE // {eraSpec.yearLabel}
              </span>
            </div>
            <CopyShareLinkButton label="Share 3D Vehicle View" />
          </div>

          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-wide text-white">
              {selectedTeam.name} // {eraSpec.title}
            </h1>
            <p className="font-mono text-xs text-[#8494AB] mt-0.5">
              {activeCarName} • {eraSpec.subtitle}
            </p>
          </div>
        </section>

        {/* 2-Bar Selectors: Era Timeline + Constructor Livery */}
        <CarSelectorBar
          currentEra={eraSpec.id}
          selectedTeam={selectedTeam}
          teams={teams}
          onSelectEra={(newEra) => setEraId(newEra)}
          onSelectTeam={handleSelectTeam}
        />

        {/* Main 3D Viewport & Technical Readout Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 3D Viewport (8 Columns) */}
          <div className="lg:col-span-8 flex flex-col gap-3">
            <div className="relative isolate h-[480px] sm:h-[560px] w-full rounded-lg border border-white/10 bg-gradient-to-b from-[#0c121e] to-[#05070c] overflow-hidden shadow-2xl">
              {/* Floating Top Controls Dock */}
              <div className="absolute top-3 left-3 z-10">
                <CarViewportControls
                  isAutoRotating={isAutoRotating}
                  onToggleAutoRotate={handleToggleAutoRotate}
                  onResetCamera={handleResetCamera}
                  showAero={showAero}
                  onToggleAero={() => setShowAero(!showAero)}
                  is2026Era={eraSpec.id === '2026_active_aero'}
                  activeAeroMode={activeAeroMode}
                  onToggleActiveAeroMode={() =>
                    setActiveAeroMode(activeAeroMode === 'corner' ? 'straight' : 'corner')
                  }
                  showHotspots={showHotspots}
                  onToggleHotspots={() => setShowHotspots(!showHotspots)}
                  showTyreSelector={eraSpec.id !== '1950s_front_engine'}
                  tyreCompound={tyreCompound as TyreCompound}
                  onSelectTyreCompound={(c) => setTyreCompound(c)}
                />
              </div>

              {/* WebGL Canvas (stable DOM element instance) */}
              {isContextLost ? (
                <div
                  className="absolute inset-0 flex flex-col items-center justify-center bg-[#090B10] p-6 text-center z-30"
                  role="alert"
                >
                  <span className="text-3xl mb-2">⚠️</span>
                  <h3 className="text-lg font-bold text-white mb-2 font-mono">
                    3D VEHICLE PIPELINE SUSPENDED
                  </h3>
                  <p className="text-sm text-slate-400 mb-4 max-w-sm">
                    WebGL context was suspended by the browser or GPU driver. Restore the canvas to resume 3D inspection.
                  </p>
                  <button
                    type="button"
                    className="px-4 py-2 bg-sky-500 hover:bg-sky-400 text-black font-mono font-bold text-xs rounded transition-colors"
                    onClick={() => setIsContextLost(false)}
                  >
                    RESTORE 3D VIEWPORT
                  </button>
                </div>
              ) : (
                <CanvasErrorBoundary
                  fallbackTitle={`${selectedTeam.name} 3D Viewport Fault`}
                  onReset={handleResetCamera}
                >
                  <Canvas
                    shadows={{ type: THREE.PCFSoftShadowMap }}
                    dpr={[1, 2]}
                    frameloop={needsContinuousFrames ? 'always' : 'demand'}
                    camera={{ position: [3.6, 1.3, 3.1], fov: 38 }}
                    gl={{ antialias: true, alpha: false, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.2, powerPreference: 'high-performance' }}
                  >
                    <CarsWebGLGuard
                      onLost={() => setIsContextLost(true)}
                      onRestored={() => setIsContextLost(false)}
                    />
                    <CarsCanvasInvalidator
                      trigger={`${eraSpec.id}_${selectedTeam.id}_${activeAeroMode}_${tyreCompound}_${showHotspots}_${showAero}_${selectedHotspot?.id ?? ''}`}
                      invalidateRef={invalidateRef}
                    />
                    <PerfDebugCollector />
                    <CarStudioLighting selectedTeamColor={selectedTeam.color} />

                    <CameraControls
                      ref={controlsRef} minDistance={2.2} maxDistance={9.0}
                      maxPolarAngle={Math.PI / 2 + 0.02} minPolarAngle={Math.PI / 12}
                      onStart={() => setIsInteracting(true)} onEnd={() => setIsInteracting(false)}
                    />

                    <AutoRotateHelper controlsRef={controlsRef} enabled={isAutoRotateActive} />

                    {/* Inner Suspense keeps Canvas DOM element mounted */}
                    <Suspense fallback={null}>
                      <InteractiveCarModel
                        team={selectedTeam}
                        eraSpec={eraSpec}
                        showAero={showAero}
                        hasReducedMotion={hasReducedMotion}
                        onHoverPart={setHoveredPart}
                        is2026Inspector={eraSpec.id === '2026_active_aero'}
                        activeAeroMode={activeAeroMode}
                        tyreCompound={tyreCompound as TyreCompound}
                      />

                      {showHotspots && (
                        <CarHotspotPins
                          hotspots={eraHotspots}
                          selectedHotspotId={selectedHotspot?.id}
                          onSelectHotspot={handleSelectHotspot}
                        />
                      )}

                      <ContactShadows
                        key={`${eraSpec.id}-${showAero}`}
                        frames={1}
                        position={[0, 0, 0]}
                        opacity={0.85}
                        scale={16}
                        blur={2.0}
                        far={4}
                        color={showAero ? '#00D2FF' : '#000000'}
                      />
                    </Suspense>
                  </Canvas>
                </CanvasErrorBoundary>
              )}

              {/* Hovered Component Telemetry HUD Overlay */}
              {hoveredPart && (
                <div className="absolute bottom-3 left-3 z-10 max-w-sm rounded border border-white/10 bg-[#05070c]/90 p-3 font-mono text-xs backdrop-blur-md">
                  <div className="flex items-center gap-1.5 text-[10px] text-[#8494AB] uppercase">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#E10600]" />
                    <span>{hoveredPart.category} // TELEMETRY</span>
                  </div>
                  <div className="font-bold text-white text-sm mt-0.5">{hoveredPart.name}</div>
                  <div className="text-[#8494AB] text-[11px] mt-1">{hoveredPart.detail}</div>
                  <div className="text-emerald-400 font-bold mt-1">{hoveredPart.stat}</div>
                </div>
              )}
            </div>
          </div>

          {/* Right Technical Specification & Hotspot Anatomy Panel (4 Columns) */}
          <div className="lg:col-span-4 flex flex-col gap-4">
            {selectedHotspot && (
              <CarAnatomyPanel
                hotspot={selectedHotspot}
                onClose={() => setSelectedHotspot(null)}
              />
            )}
            <CarSpecPanel eraSpec={eraSpec} selectedTeam={selectedTeam} />
          </div>
        </div>
      </div>
    </div>
  );
};

export default CarsArchive;
