import * as THREE from 'three';
import type { CarEraSpec } from './carEraRegistry';
import type { GeneratedLiveryTextures, TeamLike, TyreCompound } from './carLiveryGenerator';
import {
  resolveCanonicalTeamId,
  CONSTRUCTOR_EMBLEMS,
  type ConstructorEmblemConfig,
} from '../../components/FallbackImage/constructorEmblems';

export type CanonicalMaterialZone =
  | 'body_primary'
  | 'body_accent'
  | 'carbon_exposed'
  | 'front_wing'
  | 'rear_wing'
  | 'halo'
  | 'tire_sidewall'
  | 'brake_disc'
  | 'cockpit';

export const CANONICAL_MATERIAL_ZONES: readonly CanonicalMaterialZone[] = [
  'body_primary',
  'body_accent',
  'carbon_exposed',
  'front_wing',
  'rear_wing',
  'halo',
  'tire_sidewall',
  'brake_disc',
  'cockpit',
] as const;

// Fallback legacy OBJ/GLB mesh material map for backwards compatibility
export const LEGACY_OBJ_MATERIAL_MAP: Record<string, CanonicalMaterialZone> = {
  // Main Monocoque Body & Engine Cover
  'Default_OBJ.003': 'body_primary',
  'Default_OBJ.007': 'body_primary',
  'Default_OBJ.008': 'body_primary',

  // Rear Wing & Endplates
  'Default_OBJ.006': 'body_accent',

  // Front Wing Multi-Tier Airfoils & Floor Diffuser
  'Default_OBJ.005': 'carbon_exposed',
  'Default_OBJ.009': 'carbon_exposed',

  // Wheels & Tyres
  'Default_OBJ.011': 'tire_sidewall',
  'Default_OBJ.013': 'tire_sidewall',
  'Default_OBJ.004': 'tire_sidewall',

  // Titanium Halo Safety Cell
  'Default_OBJ.002': 'halo',

  // Brake Discs & Mechanicals
  'Default_OBJ.001': 'brake_disc',
};

/**
 * Resolves a mesh material name to a canonical Blender material zone.
 * Matches canonical zone names directly, then checks legacy Default_OBJ aliases,
 * then falls back to fuzzy substring matching, and finally defaults to carbon_exposed.
 */
export function getCanonicalMaterialZone(matName?: string | null): CanonicalMaterialZone {
  if (!matName) return 'carbon_exposed';

  const normalized = matName.trim().toLowerCase();

  // 1. Direct canonical name check
  if (CANONICAL_MATERIAL_ZONES.includes(normalized as CanonicalMaterialZone)) {
    return normalized as CanonicalMaterialZone;
  }

  // 2. Exact match in legacy map
  if (LEGACY_OBJ_MATERIAL_MAP[matName]) {
    return LEGACY_OBJ_MATERIAL_MAP[matName];
  }

  // 3. Substring / fuzzy heuristic (order matters: cockpit before wheel)
  if (normalized.includes('cockpit') || normalized.includes('interior') || normalized.includes('steering')) {
    return 'cockpit';
  }
  if (normalized.includes('body_primary') || normalized.includes('paint') || normalized.includes('chassis')) {
    return 'body_primary';
  }
  if (normalized.includes('body_accent') || normalized.includes('accent')) {
    return 'body_accent';
  }
  if (normalized.includes('front_wing') || normalized.includes('wing_front')) {
    return 'front_wing';
  }
  if (normalized.includes('rear_wing') || normalized.includes('wing_rear')) {
    return 'rear_wing';
  }
  if (normalized.includes('halo')) {
    return 'halo';
  }
  if (normalized.includes('tire') || normalized.includes('wheel') || normalized.includes('tyre')) {
    return 'tire_sidewall';
  }
  if (normalized.includes('brake') || normalized.includes('disc') || normalized.includes('caliper')) {
    return 'brake_disc';
  }
  if (normalized.includes('carbon')) {
    return 'carbon_exposed';
  }

  return 'carbon_exposed';
}

/**
 * Backward compatibility alias for getCanonicalMaterialZone
 */
export function getMaterialRole(matName?: string): CanonicalMaterialZone {
  return getCanonicalMaterialZone(matName);
}

function resolveColors(team: TeamLike): { primary: string; secondary: string; accent: string } {
  const id = typeof team === 'string' ? team : team.id;
  const canonicalId = resolveCanonicalTeamId(id) ?? id.toLowerCase().replace(/[^a-z0-9]/g, '');
  const emblem: ConstructorEmblemConfig | undefined = CONSTRUCTOR_EMBLEMS[canonicalId];

  if (emblem) {
    return {
      primary: emblem.primaryColor,
      secondary: emblem.secondaryColor,
      accent: emblem.accentColor ?? '#00D2FF',
    };
  }

  if (typeof team !== 'string' && team.color) {
    return {
      primary: team.color,
      secondary: '#FFFFFF',
      accent: '#00D2FF',
    };
  }

  return {
    primary: '#E10600',
    secondary: '#FFFFFF',
    accent: '#0A0E18',
  };
}

export interface EraCarMaterialsConfig {
  team: TeamLike;
  eraSpec?: CarEraSpec;
  liveryTextures?: GeneratedLiveryTextures;
  tyreCompound?: TyreCompound;
}

/**
 * Factory creating authentic PBR clearcoat materials for all 9 canonical zones.
 * Each caller owns the returned materials and must dispose them upon teardown.
 */
export function createEraCarMaterials({
  team,
  eraSpec,
  liveryTextures,
}: EraCarMaterialsConfig): Record<CanonicalMaterialZone, THREE.Material> {
  const colors = resolveColors(team);
  const isVintage = eraSpec?.id === '1950s_front_engine';
  const clearcoat = isVintage ? 0.72 : 1.0;
  const clearcoatRoughness = isVintage ? 0.14 : 0.08;

  const bodyPrimary = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(liveryTextures?.liveryMap ? '#FFFFFF' : colors.primary),
    metalness: isVintage ? 0.45 : 0.78,
    roughness: isVintage ? 0.24 : 0.16,
    clearcoat,
    clearcoatRoughness,
    reflectivity: 1.0,
    map: liveryTextures?.liveryMap ?? null,
  });

  const bodyAccent = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(colors.secondary),
    metalness: isVintage ? 0.48 : 0.8,
    roughness: isVintage ? 0.24 : 0.2,
    clearcoat,
    clearcoatRoughness,
  });

  const carbonExposed = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#10131A'),
    metalness: 0.18,
    roughness: 0.65,
    roughnessMap: liveryTextures?.carbonRoughnessMap ?? null,
    bumpMap: liveryTextures?.carbonBumpMap ?? null,
    bumpScale: 0.008,
  });

  const frontWing = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(colors.primary),
    metalness: 0.65,
    roughness: 0.2,
    clearcoat: 0.7,
    clearcoatRoughness: 0.1,
  });

  const rearWing = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(colors.secondary),
    metalness: 0.7,
    roughness: 0.2,
    clearcoat: 0.7,
    clearcoatRoughness: 0.1,
  });

  const halo = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#282C35'),
    metalness: 0.9,
    roughness: 0.32,
  });

  // Artist Sketchfab GLBs pack arbitrary tyre UV islands across sidewalls and treads,
  // so avoid distorted planar texture wrapping and use clean matte vulcanized rubber.
  const tireSidewall = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#17191F'),
    metalness: 0.04,
    roughness: 0.88,
  });

  const brakeDisc = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#383C44'),
    metalness: 0.65,
    roughness: 0.62,
  });

  const cockpit = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#12141A'),
    metalness: 0.15,
    roughness: 0.78,
  });

  return {
    body_primary: bodyPrimary,
    body_accent: bodyAccent,
    carbon_exposed: carbonExposed,
    front_wing: frontWing,
    rear_wing: rearWing,
    halo: halo,
    tire_sidewall: tireSidewall,
    brake_disc: brakeDisc,
    cockpit: cockpit,
  };
}

/**
 * Deterministically disposes all 9 materials in a material set.
 */
export function disposeCarMaterials(materials: Record<CanonicalMaterialZone, THREE.Material>): void {
  for (const mat of Object.values(materials)) {
    mat.dispose();
  }
}

export interface WheelSidewallSpec {
  id: 'fl' | 'fr' | 'rl' | 'rr';
  position: [number, number, number];
  radius: number;
  sideSign: 1 | -1;
}

/**
 * Extracts outer sidewall ring transforms for all 4 wheels from a GLB's merged
 * `tire_sidewall` mesh by partitioning vertices into (front/rear x left/right) quadrants.
 */
export function extractWheelSidewallSpecs(root: THREE.Object3D): WheelSidewallSpec[] {
  const quads: Record<
    'fl' | 'fr' | 'rl' | 'rr',
    { xMin: number; xMax: number; yMin: number; yMax: number; zMin: number; zMax: number; count: number }
  > = {
    fl: { xMin: Infinity, xMax: -Infinity, yMin: Infinity, yMax: -Infinity, zMin: Infinity, zMax: -Infinity, count: 0 },
    fr: { xMin: Infinity, xMax: -Infinity, yMin: Infinity, yMax: -Infinity, zMin: Infinity, zMax: -Infinity, count: 0 },
    rl: { xMin: Infinity, xMax: -Infinity, yMin: Infinity, yMax: -Infinity, zMin: Infinity, zMax: -Infinity, count: 0 },
    rr: { xMin: Infinity, xMax: -Infinity, yMin: Infinity, yMax: -Infinity, zMin: Infinity, zMax: -Infinity, count: 0 },
  };

  root.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    const matName = Array.isArray(mesh.material) ? mesh.material[0]?.name : mesh.material?.name;
    if (getCanonicalMaterialZone(matName) !== 'tire_sidewall') return;

    const posAttr = mesh.geometry?.getAttribute?.('position');
    if (!posAttr) return;

    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      const key = `${x >= 0 ? 'f' : 'r'}${z >= 0 ? 'l' : 'r'}` as 'fl' | 'fr' | 'rl' | 'rr';
      const q = quads[key];
      q.count++;
      if (x < q.xMin) q.xMin = x;
      if (x > q.xMax) q.xMax = x;
      if (y < q.yMin) q.yMin = y;
      if (y > q.yMax) q.yMax = y;
      if (z < q.zMin) q.zMin = z;
      if (z > q.zMax) q.zMax = z;
    }
  });

  const specs: WheelSidewallSpec[] = [];
  for (const id of ['fl', 'fr', 'rl', 'rr'] as const) {
    const q = quads[id];
    if (q.count === 0) continue;
    const radius = Math.max(0.05, (q.yMax - q.yMin) / 2);
    const cx = (q.xMin + q.xMax) / 2;
    const cy = (q.yMin + q.yMax) / 2;
    const sideSign: 1 | -1 = id.endsWith('l') ? 1 : -1;
    const outerZ = sideSign > 0 ? q.zMax : q.zMin;
    specs.push({
      id,
      position: [cx, cy, outerZ + sideSign * 0.004],
      radius,
      sideSign,
    });
  }

  return specs;
}
