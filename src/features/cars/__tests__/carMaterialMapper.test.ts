import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import {
  CANONICAL_MATERIAL_ZONES,
  getCanonicalMaterialZone,
  getMaterialRole,
  createEraCarMaterials,
  disposeCarMaterials,
  extractWheelSidewallSpecs,
} from '../carMaterialMapper';
import { getCarEraSpec } from '../carEraRegistry';

describe('carMaterialMapper', () => {
  describe('Canonical Zone Resolution', () => {
    it('resolves direct canonical zone names identically', () => {
      for (const zone of CANONICAL_MATERIAL_ZONES) {
        expect(getCanonicalMaterialZone(zone)).toBe(zone);
        expect(getCanonicalMaterialZone(`  ${zone.toUpperCase()}  `)).toBe(zone);
      }
    });

    it('resolves legacy Default_OBJ aliases correctly', () => {
      expect(getCanonicalMaterialZone('Default_OBJ.003')).toBe('body_primary');
      expect(getCanonicalMaterialZone('Default_OBJ.007')).toBe('body_primary');
      expect(getCanonicalMaterialZone('Default_OBJ.008')).toBe('body_primary');
      expect(getCanonicalMaterialZone('Default_OBJ.006')).toBe('body_accent');
      expect(getCanonicalMaterialZone('Default_OBJ.005')).toBe('carbon_exposed');
      expect(getCanonicalMaterialZone('Default_OBJ.009')).toBe('carbon_exposed');
      expect(getCanonicalMaterialZone('Default_OBJ.011')).toBe('tire_sidewall');
      expect(getCanonicalMaterialZone('Default_OBJ.013')).toBe('tire_sidewall');
      expect(getCanonicalMaterialZone('Default_OBJ.004')).toBe('tire_sidewall');
      expect(getCanonicalMaterialZone('Default_OBJ.002')).toBe('halo');
      expect(getCanonicalMaterialZone('Default_OBJ.001')).toBe('brake_disc');
    });

    it('resolves fuzzy substring names and safe fallback', () => {
      expect(getCanonicalMaterialZone('chassis_paint_front')).toBe('body_primary');
      expect(getCanonicalMaterialZone('front_wing_flap')).toBe('front_wing');
      expect(getCanonicalMaterialZone('rear_wing_mainplane')).toBe('rear_wing');
      expect(getCanonicalMaterialZone('titanium_halo_spar')).toBe('halo');
      expect(getCanonicalMaterialZone('wheel_tyre_compound')).toBe('tire_sidewall');
      expect(getCanonicalMaterialZone('brake_caliper_carbon')).toBe('brake_disc');
      expect(getCanonicalMaterialZone('cockpit_steering_wheel')).toBe('cockpit');
      expect(getCanonicalMaterialZone('unmapped_mystery_part')).toBe('carbon_exposed');
      expect(getCanonicalMaterialZone(null)).toBe('carbon_exposed');
      expect(getCanonicalMaterialZone(undefined)).toBe('carbon_exposed');
    });

    it('backward compatibility helper getMaterialRole returns exact same result', () => {
      expect(getMaterialRole('Default_OBJ.003')).toBe('body_primary');
      expect(getMaterialRole('body_accent')).toBe('body_accent');
    });
  });

  describe('createEraCarMaterials & disposeCarMaterials', () => {
    it('creates all 9 canonical PBR materials with clearcoat and correct physical properties', () => {
      const materials = createEraCarMaterials({
        team: 'ferrari',
      });

      // Verify all 9 zones exist
      for (const zone of CANONICAL_MATERIAL_ZONES) {
        expect(materials[zone]).toBeDefined();
        expect(materials[zone]).toBeInstanceOf(THREE.Material);
      }

      // Verify body_primary clearcoat PBR properties
      const bodyPrimary = materials.body_primary as THREE.MeshPhysicalMaterial;
      expect(bodyPrimary.isMeshPhysicalMaterial).toBe(true);
      expect(bodyPrimary.clearcoat).toBeGreaterThanOrEqual(0.8);
      expect(bodyPrimary.clearcoatRoughness).toBeLessThanOrEqual(0.1);
      expect(bodyPrimary.metalness).toBeGreaterThan(0.5);

      // Verify body_accent clearcoat PBR properties
      const bodyAccent = materials.body_accent as THREE.MeshPhysicalMaterial;
      expect(bodyAccent.isMeshPhysicalMaterial).toBe(true);
      expect(bodyAccent.clearcoat).toBeGreaterThanOrEqual(0.7);

      // Verify halo titanium properties
      const halo = materials.halo as THREE.MeshStandardMaterial;
      expect(halo.metalness).toBeGreaterThanOrEqual(0.85);

      // Verify tire sidewall high-roughness rubber properties
      const tire = materials.tire_sidewall as THREE.MeshStandardMaterial;
      expect(tire.roughness).toBeGreaterThanOrEqual(0.8);
      expect(tire.metalness).toBeLessThan(0.1);
    });

    it('attaches livery, carbon bump, and tyre sidewall textures and calibrates vintage 1950s enamel', () => {
      const fakeTexture = new THREE.Texture();
      const fakeBump = new THREE.Texture();
      const fakeTyre = new THREE.Texture();
      const liveryTextures = {
        liveryMap: fakeTexture as unknown as THREE.CanvasTexture,
        carbonRoughnessMap: fakeTexture as unknown as THREE.CanvasTexture,
        carbonBumpMap: fakeBump as unknown as THREE.CanvasTexture,
        tyreSidewallMap: fakeTyre as unknown as THREE.CanvasTexture,
        dispose: vi.fn(),
      };

      const materials = createEraCarMaterials({
        team: 'mclaren',
        eraSpec: getCarEraSpec('2024_ground_effect'),
        liveryTextures,
      });

      const bodyPrimary = materials.body_primary as THREE.MeshPhysicalMaterial;
      expect(bodyPrimary.map).toBe(fakeTexture);
      expect(bodyPrimary.clearcoat).toBe(1.0);
      expect(bodyPrimary.clearcoatRoughness).toBe(0.08);

      const carbonExposed = materials.carbon_exposed as THREE.MeshStandardMaterial;
      expect(carbonExposed.roughnessMap).toBe(fakeTexture);
      expect(carbonExposed.bumpMap).toBe(fakeBump);
      expect(carbonExposed.bumpScale).toBe(0.008);

      const tire = materials.tire_sidewall as THREE.MeshStandardMaterial;
      expect(tire.map).toBeNull();
      expect(tire.roughness).toBe(0.88);

      const vintageMaterials = createEraCarMaterials({
        team: 'ferrari',
        eraSpec: getCarEraSpec('1950s_front_engine'),
      });
      const vintageBody = vintageMaterials.body_primary as THREE.MeshPhysicalMaterial;
      expect(vintageBody.clearcoat).toBe(0.72);
      expect(vintageBody.clearcoatRoughness).toBe(0.14);
      disposeCarMaterials(vintageMaterials);

      // Test deterministic disposal
      const disposeSpies = Object.values(materials).map((m) => vi.spyOn(m, 'dispose'));
      disposeCarMaterials(materials);

      for (const spy of disposeSpies) {
        expect(spy).toHaveBeenCalled();
      }
    });

    it('extracts 4 quadrant wheel sidewall specs from a merged tire_sidewall mesh', () => {
      const group = new THREE.Group();
      // 8 vertices (2 per wheel quadrant) representing FL, FR, RL, RR outer/inner bounds
      const positions = new Float32Array([
        1.2, 0.0, 0.7, 1.8, 0.7, 1.0, // FL: cx=1.5, cy=0.35, r=0.35, outerZ=+1.0
        1.2, 0.0, -0.7, 1.8, 0.7, -1.0, // FR: outerZ=-1.0
        -2.0, 0.0, 0.6, -1.4, 0.7, 1.05, // RL: outerZ=+1.05
        -2.0, 0.0, -0.6, -1.4, 0.7, -1.05, // RR: outerZ=-1.05
      ]);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.MeshStandardMaterial({ name: 'tire_sidewall' });
      const mesh = new THREE.Mesh(geo, mat);
      group.add(mesh);

      const specs = extractWheelSidewallSpecs(group);
      expect(specs).toHaveLength(4);
      const fl = specs.find((s) => s.id === 'fl')!;
      const rr = specs.find((s) => s.id === 'rr')!;
      expect(fl.position[0]).toBeCloseTo(1.5, 3);
      expect(fl.position[1]).toBeCloseTo(0.35, 3);
      expect(fl.position[2]).toBeCloseTo(1.004, 3);
      expect(fl.radius).toBeCloseTo(0.35, 3);
      expect(rr.position[2]).toBeCloseTo(-1.054, 3);
      expect(rr.sideSign).toBe(-1);

      geo.dispose();
      mat.dispose();
    });
  });
});
