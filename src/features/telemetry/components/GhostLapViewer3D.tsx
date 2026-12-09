import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Html } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import type { TelemetryShowdown, TelemetrySample } from '../../../types/telemetry';
import { computeGhostTelemetryFrame } from '../telemetryMath';
import { CanvasErrorBoundary } from '../../cars/components/CanvasErrorBoundary';
import { PerfDebugCollector } from '../../cars/components/PerfDebugOverlay';
import { attachWebGLContextLossGuard } from '../../../utils/webglDisposal';
import { useDisposableResource } from '../../../hooks/useDisposableResource';
import { getCuratedCorners } from '../../../data/circuitCorners';
import { useOptionalReducedMotion } from '../../../contexts/UserPreferencesContext';
import type { CameraMode, TrackRibbonMode } from './TelemetryCustomizerBar';

export interface PlaybackHandle {
  time: number;
  duration: number;
  isPlaying: boolean;
  speed: number;
  loop?: boolean;
}

interface GhostLapViewer3DProps {
  showdown: TelemetryShowdown;
  trackCoordinates: [number, number, number][];
  playbackRef: React.MutableRefObject<PlaybackHandle>;
  currentTime: number;
  isPlaying: boolean;
  scrubProgress?: number | null;
  onTimeUpdate?: (time: number) => void;
  cameraMode?: CameraMode;
  trackMode?: TrackRibbonMode;
  elevationExaggeration?: number;
  showCorners?: boolean;
  colorAOverride?: string;
  colorBOverride?: string;
}

const TRAIL_POINTS = 24;
const WORLD_UP = new THREE.Vector3(0, 1, 0);

function sampleAtDistanceFraction(samples: TelemetrySample[], u: number): TelemetrySample | undefined {
  if (!samples.length) return undefined;
  let low = 0;
  let high = samples.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (samples[mid].distanceFraction < u) low = mid + 1;
    else high = mid;
  }
  return samples[low];
}

// Invalidation trigger for demand frameloop
const SceneInvalidator: React.FC<{ trigger: unknown }> = ({ trigger }) => {
  const { invalidate } = useThree();
  useEffect(() => {
    invalidate();
  }, [trigger, invalidate]);
  return null;
};

const GhostWebGLGuard: React.FC<{ onLost: () => void; onRestored: () => void }> = ({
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

// 3D Track Ribbon with Vertex Colors Supporting Sectors, Dominance, Speed Heatmap, and Elevation
const MiniSectorTrackRibbon: React.FC<{
  catmull: THREE.CatmullRomCurve3;
  showdown: TelemetryShowdown;
  trackMode: TrackRibbonMode;
  colorAHex: string;
  colorBHex: string;
}> = ({ catmull, showdown, trackMode, colorAHex, colorBHex }) => {
  const tubeGeometry = useDisposableResource(
    () => {
      const segments = 250;
      const radialSegments = 8;
      const radius = 0.28;
      const geo = new THREE.TubeGeometry(catmull, segments, radius, radialSegments, true);

      const positionAttr = geo.getAttribute('position');
      const vertexCount = positionAttr.count;
      const colors = new Float32Array(vertexCount * 3);

      const colorA = new THREE.Color(colorAHex);
      const colorB = new THREE.Color(colorBHex);
      const tieColor = new THREE.Color('#FFFFFF');
      const neutralColor = new THREE.Color('#94A3B8');
      const slowColor = new THREE.Color('#38BDF8');
      const midColor = new THREE.Color('#F59E0B');
      const fastColor = new THREE.Color('#EF4444');
      const valleyColor = new THREE.Color('#0EA5E9');
      const peakColor = new THREE.Color('#F59E0B');
      const workingColor = new THREE.Color();
      const tmpPoint = new THREE.Vector3();

      let minY = Infinity;
      let maxY = -Infinity;
      if (trackMode === 'elevation') {
        for (let s = 0; s <= segments; s++) {
          catmull.getPointAt(s / segments, tmpPoint);
          if (tmpPoint.y < minY) minY = tmpPoint.y;
          if (tmpPoint.y > maxY) maxY = tmpPoint.y;
        }
      }
      const ySpan = Math.max(0.05, maxY - minY);

      // Precompute ring color once per segment ring (zero per-vertex lookups)
      const ringColors = new Float32Array((segments + 1) * 3);
      for (let ring = 0; ring <= segments; ring++) {
        const u = ring / segments;

        if (trackMode === 'sectors') {
          const sectorIndex = Math.min(24, Math.floor(u * 25));
          const sector = showdown.miniSectors25?.[sectorIndex];
          if (sector?.fasterDriver === 'A') workingColor.copy(colorA);
          else if (sector?.fasterDriver === 'B') workingColor.copy(colorB);
          else workingColor.copy(tieColor);
        } else if (trackMode === 'dominance') {
          const sA = sampleAtDistanceFraction(showdown.driverA.samples, u);
          const sB = sampleAtDistanceFraction(showdown.driverB.samples, u);
          if (sA && sB) {
            const delta = sA.elapsedTime - sB.elapsedTime;
            const intensity = Math.min(1, Math.abs(delta) / 0.3);
            if (delta < -0.01) {
              workingColor.copy(neutralColor).lerp(colorA, intensity);
            } else if (delta > 0.01) {
              workingColor.copy(neutralColor).lerp(colorB, intensity);
            } else {
              workingColor.copy(tieColor);
            }
          } else {
            workingColor.copy(tieColor);
          }
        } else if (trackMode === 'speed') {
          const sA = sampleAtDistanceFraction(showdown.driverA.samples, u);
          const sB = sampleAtDistanceFraction(showdown.driverB.samples, u);
          const avgSpd = sA && sB ? 0.5 * (sA.speed + sB.speed) : 200;
          const norm = Math.max(0, Math.min(1, (avgSpd - 75) / (330 - 75)));
          if (norm < 0.5) {
            workingColor.copy(slowColor).lerp(midColor, norm * 2);
          } else {
            workingColor.copy(midColor).lerp(fastColor, (norm - 0.5) * 2);
          }
        } else {
          catmull.getPointAt(u, tmpPoint);
          const elevNorm = Math.max(0, Math.min(1, (tmpPoint.y - minY) / ySpan));
          workingColor.copy(valleyColor).lerp(peakColor, elevNorm);
        }

        ringColors[ring * 3] = workingColor.r;
        ringColors[ring * 3 + 1] = workingColor.g;
        ringColors[ring * 3 + 2] = workingColor.b;
      }

      const ringSize = radialSegments + 1;
      for (let i = 0; i < vertexCount; i++) {
        const ringIndex = Math.min(segments, Math.floor(i / ringSize));
        colors[i * 3] = ringColors[ringIndex * 3];
        colors[i * 3 + 1] = ringColors[ringIndex * 3 + 1];
        colors[i * 3 + 2] = ringColors[ringIndex * 3 + 2];
      }

      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      return geo;
    },
    (geo) => geo.dispose(),
    [catmull, showdown, trackMode, colorAHex, colorBHex]
  );

  if (!tubeGeometry) return null;

  return (
    <mesh geometry={tubeGeometry}>
      <meshStandardMaterial vertexColors roughness={0.35} metalness={0.65} />
    </mesh>
  );
};

// Optional Corner Apex Pins along Track Spline
const CornerPins: React.FC<{
  catmull: THREE.CatmullRomCurve3;
  circuitId: string;
}> = ({ catmull, circuitId }) => {
  const markers = useMemo(() => {
    const corners = getCuratedCorners(circuitId);
    const pt = new THREE.Vector3();
    return corners.map((c) => {
      const t = Math.max(0, Math.min(0.999, c.t));
      catmull.getPointAt(t, pt);
      return {
        number: c.number,
        name: c.name,
        position: [pt.x, pt.y + 0.75, pt.z] as [number, number, number],
      };
    });
  }, [catmull, circuitId]);

  if (markers.length === 0) return null;

  return (
    <>
      {markers.map((m) => (
        <Html key={m.number} position={m.position} center zIndexRange={[10, 0]}>
          <div
            title={`Turn ${m.number}: ${m.name}`}
            className="pointer-events-none select-none rounded border border-white/20 bg-[#05070c]/85 px-1.5 py-0.5 font-mono text-[9px] leading-none font-bold text-slate-200 whitespace-nowrap shadow"
          >
            T{m.number}
          </div>
        </Html>
      ))}
    </>
  );
};

// Dual 3D Ghost Cars with Brake/DRS Lights, Pre-Allocated Racing Trails, & Camera Rig
const GhostCarsAndCamera: React.FC<{
  catmull: THREE.CatmullRomCurve3;
  showdown: TelemetryShowdown;
  playbackRef: React.MutableRefObject<PlaybackHandle>;
  scrubRef: React.MutableRefObject<number | null>;
  cameraMode: CameraMode;
  orbitRef: React.RefObject<OrbitControlsImpl>;
  colorAHex: string;
  colorBHex: string;
  hasReducedMotion: boolean;
  onTimeUpdate?: (time: number) => void;
}> = ({
  catmull,
  showdown,
  playbackRef,
  scrubRef,
  cameraMode,
  orbitRef,
  colorAHex,
  colorBHex,
  hasReducedMotion,
  onTimeUpdate,
}) => {
  const ghostARef = useRef<THREE.Group>(null);
  const ghostBRef = useRef<THREE.Group>(null);
  const brakeMatARef = useRef<THREE.MeshStandardMaterial>(null);
  const brakeMatBRef = useRef<THREE.MeshStandardMaterial>(null);
  const drsMatARef = useRef<THREE.MeshStandardMaterial>(null);
  const drsMatBRef = useRef<THREE.MeshStandardMaterial>(null);
  const deltaBadgeRef = useRef<HTMLDivElement>(null);
  const lastUiSyncMsRef = useRef<number>(0);

  // Pre-allocated scratch vectors (Zero GC / GPU allocations per frame)
  const tempPosA = useMemo(() => new THREE.Vector3(), []);
  const tempPosB = useMemo(() => new THREE.Vector3(), []);
  const tempTanA = useMemo(() => new THREE.Vector3(), []);
  const tempTanB = useMemo(() => new THREE.Vector3(), []);
  const tempLookPos = useMemo(() => new THREE.Vector3(), []);
  const tempTrailPt = useMemo(() => new THREE.Vector3(), []);
  const camTargetVec = useMemo(() => new THREE.Vector3(), []);
  const camDesiredPos = useMemo(() => new THREE.Vector3(), []);
  const camMidVec = useMemo(() => new THREE.Vector3(), []);

  // Pre-allocated racing trail line objects (StrictMode-safe disposal)
  const trailAObj = useDisposableResource(
    () => {
      const geo = new THREE.BufferGeometry();
      const arr = new Float32Array(TRAIL_POINTS * 3);
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const mat = new THREE.LineBasicMaterial({ color: colorAHex, transparent: true, opacity: 0.65 });
      return new THREE.Line(geo, mat);
    },
    (line) => {
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    },
    [colorAHex]
  );

  const trailBObj = useDisposableResource(
    () => {
      const geo = new THREE.BufferGeometry();
      const arr = new Float32Array(TRAIL_POINTS * 3);
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const mat = new THREE.LineBasicMaterial({ color: colorBHex, transparent: true, opacity: 0.65 });
      return new THREE.Line(geo, mat);
    },
    (line) => {
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    },
    [colorBHex]
  );

  const totalLapA = showdown.driverA.lapTimeSeconds;
  const totalLapB = showdown.driverB.lapTimeSeconds;
  const maxLapTime = Math.max(totalLapA, totalLapB);

  const updateTrailVertices = (line: THREE.Line, headFraction: number) => {
    const posAttr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    for (let k = 0; k < TRAIL_POINTS; k++) {
      const sampleU = (((headFraction - (k / TRAIL_POINTS) * 0.04) % 1) + 1) % 1;
      catmull.getPointAt(sampleU, tempTrailPt);
      arr[k * 3] = tempTrailPt.x;
      arr[k * 3 + 1] = tempTrailPt.y + 0.14;
      arr[k * 3 + 2] = tempTrailPt.z;
    }
    posAttr.needsUpdate = true;
  };

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1);
    const pb = playbackRef.current;
    const now = performance.now();

    if (pb.isPlaying) {
      pb.time += delta * pb.speed;
      let shouldFlush = false;

      if (pb.time >= maxLapTime) {
        if (pb.loop) {
          pb.time = pb.time % maxLapTime;
          shouldFlush = true;
        } else {
          pb.time = maxLapTime;
          pb.isPlaying = false;
          shouldFlush = true;
        }
      }

      if (onTimeUpdate && (shouldFlush || now - lastUiSyncMsRef.current >= 80)) {
        lastUiSyncMsRef.current = now;
        onTimeUpdate(pb.time);
      }
    }

    const scrub = scrubRef.current;
    const { dA, dB, sampleA: sA, sampleB: sB, deltaSeconds } = computeGhostTelemetryFrame({
      samplesA: showdown.driverA.samples,
      samplesB: showdown.driverB.samples,
      sector1TimeA: showdown.driverA.sector1Time,
      sector2TimeA: showdown.driverA.sector2Time,
      totalLapA,
      sector1TimeB: showdown.driverB.sector1Time,
      sector2TimeB: showdown.driverB.sector2Time,
      totalLapB,
      sectorBoundaries: showdown.sectorBoundaries,
      playbackTime: pb.time,
      scrubDistFraction: scrub,
    });

    // Car A position, tangent & telemetry glows
    catmull.getPointAt(dA, tempPosA);
    catmull.getTangentAt(dA, tempTanA);
    if (ghostARef.current) {
      ghostARef.current.position.copy(tempPosA);
      tempLookPos.copy(tempPosA).add(tempTanA);
      ghostARef.current.up.copy(WORLD_UP);
      ghostARef.current.lookAt(tempLookPos);
    }
    if (brakeMatARef.current) {
      brakeMatARef.current.emissiveIntensity = sA.brake > 10 ? 3.5 : 0.15;
    }
    if (drsMatARef.current) {
      drsMatARef.current.emissiveIntensity = sA.drs ? 2.8 : 0.15;
    }
    if (trailAObj) updateTrailVertices(trailAObj, dA);

    // Car B position, tangent & telemetry glows
    catmull.getPointAt(dB, tempPosB);
    catmull.getTangentAt(dB, tempTanB);
    if (ghostBRef.current) {
      ghostBRef.current.position.copy(tempPosB);
      tempLookPos.copy(tempPosB).add(tempTanB);
      ghostBRef.current.up.copy(WORLD_UP);
      ghostBRef.current.lookAt(tempLookPos);
    }
    if (brakeMatBRef.current) {
      brakeMatBRef.current.emissiveIntensity = sB.brake > 10 ? 3.5 : 0.15;
    }
    if (drsMatBRef.current) {
      drsMatBRef.current.emissiveIntensity = sB.drs ? 2.8 : 0.15;
    }
    if (trailBObj) updateTrailVertices(trailBObj, dB);

    // Camera Mode Rig (snap immediately when paused or scrubbing in demand frameloop)
    const shouldSnapCamera = hasReducedMotion || !pb.isPlaying || scrub != null;
    const lerpAlpha = shouldSnapCamera ? 1 : Math.min(1, delta * 5.0);
    if (cameraMode === 'chase_a') {
      camDesiredPos.copy(tempPosA).addScaledVector(tempTanA, -3.8).addScaledVector(WORLD_UP, 2.0);
      camTargetVec.copy(tempPosA).addScaledVector(tempTanA, 2.2);
      state.camera.position.lerp(camDesiredPos, lerpAlpha);
      if (orbitRef.current) {
        orbitRef.current.target.lerp(camTargetVec, lerpAlpha);
        orbitRef.current.update();
      } else {
        state.camera.lookAt(camTargetVec);
      }
    } else if (cameraMode === 'chase_b') {
      camDesiredPos.copy(tempPosB).addScaledVector(tempTanB, -3.8).addScaledVector(WORLD_UP, 2.0);
      camTargetVec.copy(tempPosB).addScaledVector(tempTanB, 2.2);
      state.camera.position.lerp(camDesiredPos, lerpAlpha);
      if (orbitRef.current) {
        orbitRef.current.target.lerp(camTargetVec, lerpAlpha);
        orbitRef.current.update();
      } else {
        state.camera.lookAt(camTargetVec);
      }
    } else if (cameraMode === 'split') {
      camMidVec.copy(tempPosA).add(tempPosB).multiplyScalar(0.5);
      const carDist = tempPosA.distanceTo(tempPosB);
      const heightOffset = Math.max(5.5, carDist * 1.4);
      const zOffset = Math.max(7.5, carDist * 1.6);
      camDesiredPos.set(camMidVec.x, camMidVec.y + heightOffset, camMidVec.z + zOffset);
      state.camera.position.lerp(camDesiredPos, lerpAlpha);
      if (orbitRef.current) {
        orbitRef.current.target.lerp(camMidVec, lerpAlpha);
        orbitRef.current.update();
      } else {
        state.camera.lookAt(camMidVec);
      }
    }

    // Direct DOM badge update without React reconciliation (F1 timing: '-' = leader ahead)
    if (deltaBadgeRef.current) {
      const absDiff = Math.abs(deltaSeconds).toFixed(3);
      if (Math.abs(deltaSeconds) < 0.02) {
        deltaBadgeRef.current.textContent = 'INTERVAL: LEVEL';
        deltaBadgeRef.current.style.color = '#FFFFFF';
      } else if (deltaSeconds < 0) {
        deltaBadgeRef.current.textContent = `${showdown.driverA.driverCode} -${absDiff}s`;
        deltaBadgeRef.current.style.color = colorAHex;
      } else {
        deltaBadgeRef.current.textContent = `${showdown.driverB.driverCode} -${absDiff}s`;
        deltaBadgeRef.current.style.color = colorBHex;
      }
    }
  });

  return (
    <>
      {trailAObj && <primitive object={trailAObj} />}
      {trailBObj && <primitive object={trailBObj} />}

      {/* Ghost Car A */}
      <group ref={ghostARef}>
        <mesh position={[0, 0.15, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.35, 1.2, 8]} />
          <meshStandardMaterial color={colorAHex} emissive={colorAHex} emissiveIntensity={1.4} roughness={0.2} />
        </mesh>
        <mesh position={[0, 0.35, -0.15]}>
          <boxGeometry args={[0.15, 0.15, 0.35]} />
          <meshBasicMaterial color={showdown.driverA.secondaryColor} />
        </mesh>
        {/* Rear Brake Rain Light */}
        <mesh position={[0, 0.16, -0.62]}>
          <boxGeometry args={[0.12, 0.1, 0.08]} />
          <meshStandardMaterial ref={brakeMatARef} color="#FF1E1E" emissive="#FF1E1E" emissiveIntensity={0.15} />
        </mesh>
        {/* Rear Wing DRS Strip */}
        <mesh position={[0, 0.36, -0.52]}>
          <boxGeometry args={[0.42, 0.05, 0.08]} />
          <meshStandardMaterial ref={drsMatARef} color="#10B981" emissive="#10B981" emissiveIntensity={0.15} />
        </mesh>
        <Html position={[0, 0.9, 0]} center zIndexRange={[10, 0]}>
          <div
            className="rounded border bg-[#05070c]/90 px-2 py-0.5 font-mono text-[10px] font-bold text-white whitespace-nowrap shadow-md"
            style={{ borderColor: colorAHex, boxShadow: `0 0 10px ${colorAHex}88` }}
          >
            {showdown.driverA.driverCode}
          </div>
        </Html>
      </group>

      {/* Ghost Car B */}
      <group ref={ghostBRef}>
        <mesh position={[0, 0.15, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.35, 1.2, 8]} />
          <meshStandardMaterial color={colorBHex} emissive={colorBHex} emissiveIntensity={1.4} roughness={0.2} />
        </mesh>
        <mesh position={[0, 0.35, -0.15]}>
          <boxGeometry args={[0.15, 0.15, 0.35]} />
          <meshBasicMaterial color={showdown.driverB.secondaryColor} />
        </mesh>
        <mesh position={[0, 0.16, -0.62]}>
          <boxGeometry args={[0.12, 0.1, 0.08]} />
          <meshStandardMaterial ref={brakeMatBRef} color="#FF1E1E" emissive="#FF1E1E" emissiveIntensity={0.15} />
        </mesh>
        <mesh position={[0, 0.36, -0.52]}>
          <boxGeometry args={[0.42, 0.05, 0.08]} />
          <meshStandardMaterial ref={drsMatBRef} color="#10B981" emissive="#10B981" emissiveIntensity={0.15} />
        </mesh>
        <Html position={[0, 0.9, 0]} center zIndexRange={[10, 0]}>
          <div
            className="rounded border bg-[#05070c]/90 px-2 py-0.5 font-mono text-[10px] font-bold text-white whitespace-nowrap shadow-md"
            style={{ borderColor: colorBHex, boxShadow: `0 0 10px ${colorBHex}88` }}
          >
            {showdown.driverB.driverCode}
          </div>
        </Html>
      </group>

      {/* Floating Delta Badge */}
      <Html position={[0, 4.0, 0]} center zIndexRange={[10, 0]}>
        <div
          ref={deltaBadgeRef}
          className="rounded-md border border-white/15 bg-[#05070c]/95 px-3 py-1 font-mono text-xs font-bold tracking-wider whitespace-nowrap shadow-xl"
        >
          SYNCING GHOST LAPS...
        </div>
      </Html>
    </>
  );
};

export const GhostLapViewer3D: React.FC<GhostLapViewer3DProps> = ({
  showdown,
  trackCoordinates,
  playbackRef,
  currentTime,
  isPlaying,
  scrubProgress,
  onTimeUpdate,
  cameraMode = 'overview',
  trackMode = 'sectors',
  elevationExaggeration = 1,
  showCorners = true,
  colorAOverride,
  colorBOverride,
}) => {
  const orbitRef = useRef<OrbitControlsImpl>(null);
  const [is3DMode, setIs3DMode] = useState<boolean>(true);
  const [isContextLost, setIsContextLost] = useState<boolean>(false);
  const scrubRef = useRef<number | null>(scrubProgress ?? null);
  scrubRef.current = scrubProgress ?? null;

  const hasReducedMotion = useOptionalReducedMotion();

  const colorAHex = colorAOverride || showdown.driverA.teamColor;
  const colorBHex = colorBOverride || showdown.driverB.teamColor;

  // Build CatmullRom track spline with relative elevation scaling
  const catmull = useMemo(() => {
    const minY = trackCoordinates.reduce((acc, p) => Math.min(acc, p[1]), Infinity);
    const baseY = Number.isFinite(minY) ? minY : 0;
    const vectors = trackCoordinates.map((p) => {
      const y = is3DMode ? baseY + (p[1] - baseY) * elevationExaggeration : 0;
      return new THREE.Vector3(p[0], y, p[2]);
    });
    return new THREE.CatmullRomCurve3(vectors, true, 'centripetal');
  }, [trackCoordinates, is3DMode, elevationExaggeration]);

  const handleResetCamera = useCallback(() => {
    if (orbitRef.current) {
      orbitRef.current.reset();
    }
  }, []);

  useEffect(() => {
    if (cameraMode === 'overview' && orbitRef.current) {
      orbitRef.current.reset();
    }
  }, [cameraMode, showdown.slug]);

  const overlayBadgeText =
    trackMode === 'sectors'
      ? '25 MINI-SECTORS'
      : trackMode === 'dominance'
      ? 'DELTA DOMINANCE'
      : trackMode === 'speed'
      ? 'SPEED HEATMAP'
      : `ELEVATION ${elevationExaggeration}x`;

  return (
    <div className="rounded-lg border border-white/10 bg-[#11151E] p-4 flex flex-col gap-3 shadow-xl w-full">
      {/* 3D Viewport Controls Bar */}
      <div className="flex flex-wrap items-center justify-between pb-3 border-b border-white/5 gap-2">
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs font-bold text-white">
          <span className="h-2 w-2 rounded-full bg-[#E10600] animate-pulse"></span>
          <span>3D TELEMETRY GHOST-LAP VISUALIZER // {showdown.circuitName.toUpperCase()}</span>
          <span className="rounded border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-2 py-0.5 text-[10px] text-[#38BDF8]">
            {overlayBadgeText}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            className="rounded border border-white/10 bg-white/5 px-3 py-1 font-mono text-xs text-[#8494AB] hover:text-white hover:bg-white/10 transition-colors"
            onClick={handleResetCamera}
            title="Recenter track orbit camera"
            aria-label="Recenter camera"
          >
            <span>RECENTER TRACK</span>
          </button>

          <button
            type="button"
            className={`rounded border px-3 py-1 font-mono text-xs transition-colors ${
              is3DMode
                ? 'border-[#38BDF8] bg-[#38BDF8]/20 text-white font-bold'
                : 'border-white/10 bg-white/5 text-[#8494AB] hover:text-white hover:bg-white/10'
            }`}
            onClick={() => setIs3DMode(!is3DMode)}
            title="Toggle 3D Elevation Topography vs 2D Flat Map"
          >
            <span>{is3DMode ? '📐 3D ELEVATION' : '🗺️ 2D FLAT'}</span>
          </button>
        </div>
      </div>

      {/* Three.js Canvas with Demand Frameloop */}
      <div className="relative isolate w-full h-[480px] rounded overflow-hidden bg-gradient-to-b from-[#0c121e] to-[#05070c]">
        {isContextLost ? (
          <div
            className="absolute inset-0 flex flex-col items-center justify-center bg-[#090B10] p-6 text-center z-30"
            role="alert"
          >
            <span className="text-3xl mb-2">⚠️</span>
            <h3 className="text-lg font-bold text-white mb-2 font-mono">
              TELEMETRY 3D PIPELINE SUSPENDED
            </h3>
            <p className="text-sm text-slate-400 mb-4 max-w-sm">
              WebGL context was suspended by the browser or GPU driver. Restore the canvas to resume 3D ghost-lap replay.
            </p>
            <button
              type="button"
              className="px-4 py-2 bg-sky-500 hover:bg-sky-400 text-black font-mono font-bold text-xs rounded transition-colors"
              onClick={() => setIsContextLost(false)}
            >
              RESTORE 3D REPLAY
            </button>
          </div>
        ) : (
          <CanvasErrorBoundary fallbackTitle="Ghost Lap 3D Viewport Fault" onReset={handleResetCamera}>
            <Canvas
              dpr={[1, 2]}
              frameloop={isPlaying ? 'always' : 'demand'}
              camera={{ position: [0, 22, 26], fov: 42 }}
              gl={{ antialias: true, alpha: true }}
            >
              <GhostWebGLGuard
                onLost={() => setIsContextLost(true)}
                onRestored={() => setIsContextLost(false)}
              />
              <SceneInvalidator
                trigger={`${showdown.slug}_${is3DMode}_${elevationExaggeration}_${trackMode}_${cameraMode}_${showCorners}_${colorAHex}_${colorBHex}_${isPlaying}_${currentTime}_${scrubProgress ?? ''}`}
              />
            <PerfDebugCollector />

            <ambientLight intensity={0.9} />
            <directionalLight position={[10, 25, 15]} intensity={1.5} color="#FFFFFF" />
            <pointLight position={[-15, 10, -10]} intensity={0.9} color={colorAHex} />
            <pointLight position={[15, 10, -10]} intensity={0.9} color={colorBHex} />

            {/* 1 Draw Call Track Ribbon */}
            <MiniSectorTrackRibbon
              catmull={catmull}
              showdown={showdown}
              trackMode={trackMode}
              colorAHex={colorAHex}
              colorBHex={colorBHex}
            />

            {/* Curated Corner Apex Markers */}
            {showCorners && <CornerPins catmull={catmull} circuitId={showdown.circuitId} />}

            {/* Dual Ghost Cars + Trails + Follow Camera Rig */}
            <GhostCarsAndCamera
              catmull={catmull}
              showdown={showdown}
              playbackRef={playbackRef}
              scrubRef={scrubRef}
              cameraMode={cameraMode}
              orbitRef={orbitRef}
              colorAHex={colorAHex}
              colorBHex={colorBHex}
              hasReducedMotion={hasReducedMotion}
              onTimeUpdate={onTimeUpdate}
            />

              <OrbitControls
                ref={orbitRef}
                enabled={cameraMode === 'overview' || cameraMode === 'free'}
                enablePan={true}
                enableZoom={true}
                enableRotate={true}
                maxPolarAngle={Math.PI / 2.05}
                minDistance={5}
                maxDistance={60}
              />
            </Canvas>
          </CanvasErrorBoundary>
        )}

        {/* Track Ribbon Dynamic Legend Overlay */}
        <div className="absolute bottom-3 left-3 flex flex-wrap items-center gap-4 rounded border border-white/10 bg-[#05070c]/85 px-3 py-1.5 font-mono text-[11px] text-white backdrop-blur-md pointer-events-none">
          {trackMode === 'speed' ? (
            <>
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#38BDF8]"></span>
                <span>LOW SPEED CORNERING</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#F59E0B]"></span>
                <span>MID CORNER</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#EF4444]"></span>
                <span>VMAX STRAIGHT</span>
              </div>
            </>
          ) : trackMode === 'elevation' ? (
            <>
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#0EA5E9]"></span>
                <span>LOWEST DATUM</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#F59E0B]"></span>
                <span>PEAK ELEVATION ({elevationExaggeration}x)</span>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: colorAHex }}></span>
                <span>{showdown.driverA.driverCode} ADVANTAGE</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: colorBHex }}></span>
                <span>{showdown.driverB.driverCode} ADVANTAGE</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-white"></span>
                <span>LEVEL</span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
