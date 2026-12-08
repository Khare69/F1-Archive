import React, { useMemo, useRef, useEffect } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import type { Team } from '../../types/f1';
import { WindTunnel } from './WindTunnel';
import {
  getCanonicalMaterialZone,
  createEraCarMaterials,
  disposeCarMaterials,
  extractWheelSidewallSpecs,
} from './carMaterialMapper';
import {
  getTeamLiveryTextures,
  TYRE_COMPOUND_META,
  type TyreCompound,
} from './carLiveryGenerator';
import type { CarEraId, CarEraSpec } from './carEraRegistry';
import { Regulation2026Overlay, type ActiveAeroMode } from './components/Regulation2026Overlay';
import { disposeObject3D } from '../../utils/webglDisposal';
import { useDisposableResource } from '../../hooks/useDisposableResource';

export interface PartHoverInfo {
  name: string;
  category: 'CHASSIS' | 'AERO' | 'POWER UNIT' | 'TYRES';
  detail: string;
  stat: string;
}

interface InteractiveCarModelProps {
  team: Team;
  showAero: boolean;
  hasReducedMotion?: boolean;
  onHoverPart?: (info: PartHoverInfo | null) => void;
  is2026Inspector?: boolean;
  activeAeroMode?: ActiveAeroMode;
  eraSpec?: CarEraSpec;
  modelUrl?: string;
  tyreCompound?: TyreCompound;
}

interface EraHitboxDef {
  id: string;
  position: [number, number, number];
  args: [number, number, number];
  name: string;
  category: PartHoverInfo['category'];
  detail: string;
  stat: string;
}

const ASSETS_BASE_URL = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_ASSETS_BASE_URL) || '/';
const MODEL_ASSET_VERSION = '2';

function withAssetVersion(url: string): string {
  return url.includes('?') ? `${url}&v=${MODEL_ASSET_VERSION}` : `${url}?v=${MODEL_ASSET_VERSION}`;
}

const DEFAULT_MODEL_URL = `${ASSETS_BASE_URL.replace(/\/$/, '')}/models/2024_ground_effect.glb`;

function buildEraHitboxes(
  eraId: CarEraId,
  team: Team,
  eraSpec?: CarEraSpec
): EraHitboxDef[] {
  const puSpec = eraSpec?.specs.engine ?? team.specs.powerUnit;

  if (eraId === '1950s_front_engine') {
    return [
      {
        id: '1950s-front-engine',
        position: [1.3, 0.45, 0],
        args: [1.4, 0.55, 0.85],
        name: 'Front-Mounted Inline Powerplant & Radiator',
        category: 'POWER UNIT',
        detail: puSpec,
        stat: `Output: ${eraSpec?.specs.powerEstimateHp ?? '~280 bhp'}`,
      },
      {
        id: '1950s-cockpit',
        position: [-0.2, 0.58, 0],
        args: [1.0, 0.5, 0.75],
        name: 'Open Cockpit & Steel Spaceframe Tub',
        category: 'CHASSIS',
        detail: 'Unbelted upright seating position behind front-mounted engine & driveshaft',
        stat: `Aero: ${eraSpec?.specs.aeroConcept ?? 'Zero downforce cigar fuselage'}`,
      },
      {
        id: '1950s-tail',
        position: [-1.35, 0.45, 0],
        args: [1.2, 0.5, 0.8],
        name: 'Tapered Tail Fairing & Side Exhaust',
        category: 'CHASSIS',
        detail: 'Narrow 16" cross-ply tyres and mechanical drum braking architecture',
        stat: `Wheelbase: ${eraSpec?.specs.wheelbaseMm ?? '~2,280 mm'}`,
      },
    ];
  }

  const isTurbo1988 = eraId === '1988_turbo';
  const isV102004 = eraId === '2004_v10';
  const is2026 = eraId === '2026_active_aero';
  const hasHalo = eraId === '2024_ground_effect' || is2026;

  const frontWingDetail = isTurbo1988
    ? 'Wide twin-plane turbo-era front wing & vertical endplates'
    : isV102004
    ? 'Multi-tier V10-era cascade wing & sculpted endplates'
    : is2026
    ? 'Active multi-element front wing coordinated with rear flap (X/Z Mode)'
    : '4-Tier ground-effect outwash wing cascade';

  const sidepodName = isTurbo1988
    ? 'Boxy Turbo Intercooler Sidepods'
    : isV102004
    ? 'Sculpted Sidepods & Cooling Chimneys'
    : is2026
    ? 'Inwash Cooling Sidepods'
    : 'Undercut Venturi Sidepod Channel';

  const sidepodDetail = isTurbo1988
    ? 'Wide boxy bodywork housing twin turbo intercoolers & flat-bottom floor'
    : isV102004
    ? 'Tightly packaged sidepods with chimney outlets & flip-up winglets'
    : is2026
    ? 'Narrowed sidepods guiding clean wake toward rear diffuser'
    : 'Downwash sidepod profile directing cooling airflow to floor';

  const rearWingName = is2026
    ? 'Active Rear Wing (X-Mode / Z-Mode)'
    : hasHalo
    ? 'Rear Wing & DRS Actuator'
    : isTurbo1988
    ? 'Twin-Element Turbo Rear Wing'
    : 'High-Downforce V10 Rear Wing & Beam Wing';

  const rearWingDetail = is2026
    ? 'Dual-mode active rear flap replacing DRS for low-drag straight & high-downforce cornering'
    : hasHalo
    ? 'Drag Reduction System (DRS) Slot Actuator & Endplate Vanes'
    : eraSpec?.specs.aeroConcept ?? 'High-downforce fixed rear aerofoil assembly';

  return [
    {
      id: 'front-wing',
      position: [2.0, 0.25, 0],
      args: [1.2, 0.4, 2.0],
      name: `${team.carName} Front Wing`,
      category: 'AERO',
      detail: frontWingDetail,
      stat: `Downforce: ${team.specs.downforce}`,
    },
    {
      id: 'cockpit',
      position: [0.45, 0.65, 0],
      args: [1.0, 0.5, 0.8],
      name: hasHalo ? 'Titanium Halo & Cockpit Surround' : 'Carbon Survival Cell & Roll Hoop',
      category: 'CHASSIS',
      detail: hasHalo
        ? 'Grade 5 Titanium Safety Cell (125 kN Load)'
        : 'Carbon monocoque survival cell & overhead roll structure',
      stat: `Team: ${team.name}`,
    },
    {
      id: 'sidepod-left',
      position: [0.2, 0.4, 0.7],
      args: [1.8, 0.45, 0.6],
      name: sidepodName,
      category: 'AERO',
      detail: sidepodDetail,
      stat: `Weight: ${eraSpec?.specs.minWeightKg ? `${eraSpec.specs.minWeightKg} kg` : team.specs.weight}`,
    },
    {
      id: 'sidepod-right',
      position: [0.2, 0.4, -0.7],
      args: [1.8, 0.45, 0.6],
      name: sidepodName,
      category: 'AERO',
      detail: sidepodDetail,
      stat: `Weight: ${eraSpec?.specs.minWeightKg ? `${eraSpec.specs.minWeightKg} kg` : team.specs.weight}`,
    },
    {
      id: 'power-unit',
      position: [-0.4, 0.7, 0],
      args: [1.6, 0.6, 0.7],
      name: hasHalo ? 'Turbo-Hybrid Power Unit & Airbox' : 'Engine Cowl & Overhead Airbox',
      category: 'POWER UNIT',
      detail: hasHalo ? team.specs.powerUnit : puSpec,
      stat: `Output: ${eraSpec?.specs.powerEstimateHp ?? team.specs.topSpeed}`,
    },
    {
      id: 'rear-wing',
      position: [-1.9, 0.8, 0],
      args: [0.8, 0.6, 1.8],
      name: rearWingName,
      category: 'AERO',
      detail: rearWingDetail,
      stat: `Top Speed: ${team.specs.topSpeed}`,
    },
  ];
}

export const InteractiveCarModel: React.FC<InteractiveCarModelProps> = ({
  team,
  showAero,
  hasReducedMotion = false,
  onHoverPart,
  is2026Inspector = false,
  activeAeroMode = 'corner',
  eraSpec,
  modelUrl = eraSpec?.modelPath ?? DEFAULT_MODEL_URL,
  tyreCompound = 'soft',
}) => {
  const { invalidate } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const frontFlapRef = useRef<THREE.Object3D | null>(null);
  const rearFlapRef = useRef<THREE.Object3D | null>(null);

  const versionedModelUrl = withAssetVersion(modelUrl);
  const { scene } = useGLTF(versionedModelUrl, '/draco/');
  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  const sceneKey = (scene as { uuid?: string } | undefined)?.uuid || versionedModelUrl;
  const teamRef = useRef(team);
  teamRef.current = team;
  const eraSpecRef = useRef(eraSpec);
  eraSpecRef.current = eraSpec;

  // Generate per-team livery textures (StrictMode-safe; shared carbon weave is cached separately)
  const liveryTextures = useDisposableResource(
    () =>
      getTeamLiveryTextures(teamRef.current, {
        eraId: eraSpecRef.current?.id,
        tyreCompound: eraSpecRef.current?.id === '1950s_front_engine' ? 'vintage' : tyreCompound,
      }),
    (textures) => textures.dispose(),
    [team.id, team.color, eraSpec?.id]
  );

  // Clone scene, bind zone materials, and extract wheel sidewall specs (StrictMode-safe)
  const carBundle = useDisposableResource(
    () => {
      const currentScene = sceneRef.current;
      if (!liveryTextures || !currentScene) return null;
      const clone = currentScene.clone(true);
      const wheelSpecs = extractWheelSidewallSpecs(clone);
      const materials = createEraCarMaterials({
        team: teamRef.current,
        eraSpec: eraSpecRef.current,
        liveryTextures,
        tyreCompound,
      });

      let foundFrontFlap: THREE.Object3D | null = null;
      let foundRearFlap: THREE.Object3D | null = null;

      clone.traverse((child) => {
        if (child.name === 'front_wing_active_flap') {
          foundFrontFlap = child;
        } else if (child.name === 'rear_wing_active_flap') {
          foundRearFlap = child;
        }

        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          mesh.castShadow = true;
          mesh.receiveShadow = true;

          const matName = Array.isArray(mesh.material)
            ? mesh.material[0]?.name
            : mesh.material?.name;

          const zone = getCanonicalMaterialZone(matName);
          mesh.material = materials[zone];
        }
      });

      clone.rotation.set(0, 0, 0);
      clone.scale.set(1, 1, 1);
      clone.position.set(0, 0, 0);

      return {
        clone,
        materials,
        frontFlap: foundFrontFlap,
        rearFlap: foundRearFlap,
        wheelSpecs,
      };
    },
    (bundle) => {
      if (!bundle) return;
      disposeObject3D(bundle.clone, { skipGeometries: true, skipTextures: true });
      disposeCarMaterials(bundle.materials);
    },
    [sceneKey, team.id, team.color, eraSpec?.id, liveryTextures]
  );

  const clonedScene = carBundle?.clone ?? null;
  const frontFlap = carBundle?.frontFlap ?? null;
  const rearFlap = carBundle?.rearFlap ?? null;
  const wheelSpecs = carBundle?.wheelSpecs ?? [];

  // Sync refs in useEffect (avoiding render-phase ref mutation)
  useEffect(() => {
    frontFlapRef.current = frontFlap;
    rearFlapRef.current = rearFlap;
  }, [frontFlap, rearFlap]);

  // Trigger a demand frame when visual properties change
  useEffect(() => {
    invalidate();
  }, [invalidate, clonedScene, activeAeroMode, tyreCompound, showAero, is2026Inspector]);

  // Subtle chassis idle vibration & 2026 active aerodynamics flap articulation (local Z span axis)
  useFrame(({ clock }, delta) => {
    if (!groupRef.current) return;
    if (!showAero && !hasReducedMotion) {
      groupRef.current.position.y = Math.sin(clock.getElapsedTime() * 1.5) * 0.015;
    } else {
      groupRef.current.position.y = 0;
    }

    if (eraSpec?.id === '2026_active_aero') {
      const isStraight = activeAeroMode === 'straight';
      // Wing span runs along local Z; positive Z rotation lifts the +X leading edge to flatten into X-mode
      const targetPitch = isStraight ? 0.3 : 0.0;
      const stepAlpha = hasReducedMotion ? 1 : Math.min(1, delta * 8);
      let stillAnimating = false;

      for (const flap of [frontFlapRef.current, rearFlapRef.current]) {
        if (!flap) continue;
        if (Math.abs(flap.rotation.z - targetPitch) <= 0.001) {
          flap.rotation.z = targetPitch;
        } else {
          flap.rotation.z = THREE.MathUtils.lerp(flap.rotation.z, targetPitch, stepAlpha);
          stillAnimating = true;
        }
      }

      if (stillAnimating) {
        invalidate();
      }
    }
  });

  const teamColor = team.color;
  const activeEraId: CarEraId = eraSpec?.id ?? '2024_ground_effect';
  const hitboxes = useMemo(
    () => buildEraHitboxes(activeEraId, team, eraSpec),
    [activeEraId, team, eraSpec]
  );
  const compoundColor = TYRE_COMPOUND_META[tyreCompound]?.color ?? '#E10600';
  const showTyreRings = activeEraId !== '1950s_front_engine' && wheelSpecs.length > 0;

  const handlePointerOver = (
    e: ThreeEvent<PointerEvent>,
    name: string,
    category: PartHoverInfo['category'],
    detail: string,
    stat: string
  ) => {
    e.stopPropagation();
    if (onHoverPart) {
      onHoverPart({ name, category, detail, stat });
    }
  };

  const handlePointerOut = () => {
    if (onHoverPart) {
      onHoverPart(null);
    }
  };

  return (
    <group ref={groupRef} dispose={null}>
      {/* Wind Tunnel Aerodynamic Particles when activated */}
      {showAero && <WindTunnel color={teamColor} speed={4.2} />}

      {/* ── AUTHENTIC CAD F1 VEHICLE MODEL ── */}
      {clonedScene && (
        <primitive
          object={clonedScene}
          onPointerOver={(e: ThreeEvent<PointerEvent>) =>
            handlePointerOver(
              e,
              `${team.name} ${team.carName}`,
              'CHASSIS',
              team.specs.chassis,
              `Power Unit: ${eraSpec?.specs.engine ?? team.specs.powerUnit}`
            )
          }
          onPointerOut={handlePointerOut}
        />
      )}

      {/* Dedicated 3D Tyre Compound Sidewall Rings (circumvents packed Sketchfab tyre UVs) */}
      {showTyreRings &&
        wheelSpecs.map((w) => (
          <mesh key={`tyre-ring-${w.id}`} position={w.position}>
            <ringGeometry args={[w.radius * 0.68, w.radius * 0.77, 48]} />
            <meshStandardMaterial
              color={compoundColor}
              emissive={compoundColor}
              emissiveIntensity={0.22}
              roughness={0.42}
              metalness={0.1}
              side={THREE.DoubleSide}
            />
          </mesh>
        ))}

      {/* 2026 FIA Regulation 3D Inspector Overlay */}
      {is2026Inspector && (
        <Regulation2026Overlay
          activeAeroMode={activeAeroMode}
          onHoverPart={onHoverPart}
          accentColor={teamColor}
        />
      )}

      {/* Interactive Raycast Telemetry Target Hotspots (invisible but raycastable, era-aware) */}
      {!is2026Inspector &&
        hitboxes.map((box) => (
          <mesh
            key={box.id}
            position={box.position}
            onPointerOver={(e) =>
              handlePointerOver(e, box.name, box.category, box.detail, box.stat)
            }
            onPointerOut={handlePointerOut}
          >
            <boxGeometry args={box.args} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
          </mesh>
        ))}
    </group>
  );
};

// Preload the default GLB model with self-hosted Draco decoder for instantaneous rendering
useGLTF.preload(withAssetVersion(DEFAULT_MODEL_URL), '/draco/');
