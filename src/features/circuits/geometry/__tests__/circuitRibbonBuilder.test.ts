import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  computeScaledElevationY,
  detectCurvatureKerbs,
  buildCircuitGeometries,
  type RibbonColorMode
} from '../circuitRibbonBuilder';

// Realistic closed loop test coordinates (a rectangle with a hairpin and elevation)
const testCoordinates: [number, number, number][] = [
  [-4, 0.0, -4],
  [0, 0.5, -4],
  [4, 1.2, -4],
  [4, 1.8, 0],
  [4, 1.0, 4],
  [1, 0.6, 4],
  [0, 0.2, 4],
  [-2, 0.1, 2],
  [-4, 0.0, 0],
  [-4, 0.0, -4]
];

describe('circuitRibbonBuilder', () => {
  describe('computeScaledElevationY', () => {
    it('returns flat 0.18 when hasRealElevation is false', () => {
      expect(computeScaledElevationY(103, 2500, 4, false)).toBe(0.18);
      expect(computeScaledElevationY(0, 2500, 1, false)).toBe(0.18);
    });

    it('scales elevation proportionally based on relative elevation and exaggeration', () => {
      const y1x = computeScaledElevationY(103, 2500, 1, true);
      const y4x = computeScaledElevationY(103, 2500, 4, true);

      expect(y4x).toBeGreaterThan(y1x);
      // For Spa (103m) at 4x, lifts visibly between 1.5 and 4.5 scene units above y = 0
      expect(y4x).toBeGreaterThanOrEqual(1.5);
      expect(y4x).toBeLessThanOrEqual(4.5);
    });

    it('clamps scaled elevation to safe maximum ceiling (<= 6.0)', () => {
      const yExtreme = computeScaledElevationY(5000, 1000, 10, true);
      expect(yExtreme).toBeLessThanOrEqual(6.0);
    });
  });

  describe('detectCurvatureKerbs', () => {
    it('detects kerbs on sharp hairpin bends', () => {
      // Loop with a sharp hairpin turn at (4, 4) turning back
      const hairpinLoop: THREE.Vector3[] = [];
      const steps = 60;
      for (let i = 0; i < steps; i++) {
        const theta = (i / steps) * Math.PI * 2;
        // Oblong shape with tight corner
        const x = Math.cos(theta) * 5;
        const z = Math.sin(theta) * 1.5;
        hairpinLoop.push(new THREE.Vector3(x, 0, z));
      }

      const kerbs = detectCurvatureKerbs(hairpinLoop, 0.03);
      expect(kerbs.length).toBeGreaterThanOrEqual(1);
      expect(kerbs[0]?.side).toMatch(/^(left|right)$/);
      expect(kerbs[0]?.peakCurvature).toBeGreaterThan(0);
    });

    it('returns 0 kerbs on empty or insufficient points', () => {
      expect(detectCurvatureKerbs([])).toEqual([]);
      expect(detectCurvatureKerbs([new THREE.Vector3(0, 0, 0)])).toEqual([]);
    });

    it('labels left turns as "left" and right turns as "right" in Three.js XZ coordinates', () => {
      // Counter-clockwise oval when viewed from +Y (turning left: +X -> -Z -> -X -> +Z)
      const leftTurnLoop: THREE.Vector3[] = [];
      const rightTurnLoop: THREE.Vector3[] = [];
      const steps = 60;
      for (let i = 0; i < steps; i++) {
        const theta = (i / steps) * Math.PI * 2;
        leftTurnLoop.push(new THREE.Vector3(Math.cos(theta) * 5, 0, -Math.sin(theta) * 1.5));
        rightTurnLoop.push(new THREE.Vector3(Math.cos(theta) * 5, 0, Math.sin(theta) * 1.5));
      }

      const leftKerbs = detectCurvatureKerbs(leftTurnLoop, 0.03);
      const rightKerbs = detectCurvatureKerbs(rightTurnLoop, 0.03);
      expect(leftKerbs.length).toBeGreaterThanOrEqual(1);
      expect(rightKerbs.length).toBeGreaterThanOrEqual(1);
      expect(leftKerbs.every((k) => k.side === 'left')).toBe(true);
      expect(rightKerbs.every((k) => k.side === 'right')).toBe(true);
    });

    it('merges a kerb cluster that wraps across the start/finish seam (n-1 -> 0)', () => {
      // Hairpin apex centered at index 0: (+X, 0) turning sharply from (+Z) through (+X) to (-Z)
      const seamLoop: THREE.Vector3[] = [];
      const steps = 60;
      for (let i = 0; i < steps; i++) {
        const theta = (i / steps) * Math.PI * 2;
        seamLoop.push(new THREE.Vector3(Math.cos(theta) * 6, 0, -Math.sin(theta) * 1.2));
      }

      const kerbs = detectCurvatureKerbs(seamLoop, 0.06);
      // Should detect 2 hairpins (one wrapping index 0, one around index 30), not 3 split fragments
      expect(kerbs.length).toBe(2);
      const wrappingSeg = kerbs.find((k) => k.endIndex >= steps);
      expect(wrappingSeg).toBeDefined();
    });

    it('places kerb vertices on the inside apex rather than the outside of a turn', () => {
      // Counter-clockwise loop (+X -> -Z): inside of every left turn is closer to origin (0,0,0)
      const ccwCoords: [number, number, number][] = [];
      for (let i = 0; i < 24; i++) {
        const theta = (i / 24) * Math.PI * 2;
        ccwCoords.push([Math.cos(theta) * 6, 0, -Math.sin(theta) * 2]);
      }
      const built = buildCircuitGeometries({
        coordinates: ccwCoords,
        elevationDeltaM: null,
        elevationSource: 'unavailable',
        exaggeration: 1,
        colorMode: 'sectors',
        trackWidth: 0.52,
        sampleCount: 120,
      });

      const redPos = built.kerbRedGeometry.getAttribute('position');
      expect(redPos).toBeDefined();
      expect(redPos.count).toBeGreaterThan(0);

      // Every kerb vertex at the tight apex (|x| > 5) must be closer to origin than the centerline |x|=6
      let checkedApexVerts = 0;
      for (let i = 0; i < redPos.count; i++) {
        const x = redPos.getX(i);
        const z = redPos.getZ(i);
        if (Math.abs(x) > 4.5 && Math.abs(z) < 0.8) {
          checkedApexVerts++;
          expect(Math.abs(x)).toBeLessThan(6.0);
        }
      }
      expect(checkedApexVerts).toBeGreaterThan(0);
    });
  });

  describe('buildCircuitGeometries', () => {
    const modes: RibbonColorMode[] = ['sectors', 'elevation', 'speed_drs'];

    modes.forEach((mode) => {
      it(`produces valid indexed geometries with zero NaN values in mode "${mode}"`, () => {
        const result = buildCircuitGeometries({
          coordinates: testCoordinates,
          elevationDeltaM: 103,
          elevationSource: 'open-meteo-srtm',
          trackSpanMeters: 2500,
          exaggeration: 4,
          colorMode: mode,
          trackWidth: 0.52,
          sampleCount: 120
        });

        // 1. Check ribbon geometry
        const posAttr = result.ribbonGeometry.getAttribute('position');
        const normAttr = result.ribbonGeometry.getAttribute('normal');
        const colAttr = result.ribbonGeometry.getAttribute('color');
        const index = result.ribbonGeometry.getIndex();

        expect(posAttr).toBeDefined();
        expect(normAttr).toBeDefined();
        expect(colAttr).toBeDefined();
        expect(index).toBeDefined();

        expect(posAttr.count).toBeGreaterThan(0);
        expect(index!.count).toBeGreaterThan(0);

        // Verify zero NaN values
        for (let i = 0; i < posAttr.array.length; i++) {
          expect(Number.isNaN(posAttr.array[i])).toBe(false);
        }
        for (let i = 0; i < normAttr.array.length; i++) {
          expect(Number.isNaN(normAttr.array[i])).toBe(false);
        }
        for (let i = 0; i < colAttr.array.length; i++) {
          expect(Number.isNaN(colAttr.array[i])).toBe(false);
        }

        // 2. Check curtain geometry
        const curtainPos = result.curtainGeometry.getAttribute('position');
        expect(curtainPos.count).toBeGreaterThan(0);
        for (let i = 0; i < curtainPos.array.length; i++) {
          expect(Number.isNaN(curtainPos.array[i])).toBe(false);
        }

        // 3. Check ground shadow geometry
        const shadowPos = result.groundShadowGeometry.getAttribute('position');
        expect(shadowPos.count).toBeGreaterThan(0);

        // 4. Check borders
        expect(result.leftBorderGeometry.getAttribute('position').count).toBeGreaterThan(0);
        expect(result.rightBorderGeometry.getAttribute('position').count).toBeGreaterThan(0);
      });
    });

    it('4x exaggeration produces strictly greater maxScaledHeight than 1x for elevated circuit', () => {
      const g1x = buildCircuitGeometries({
        coordinates: testCoordinates,
        elevationDeltaM: 103,
        elevationSource: 'open-meteo-srtm',
        exaggeration: 1,
        colorMode: 'elevation'
      });

      const g4x = buildCircuitGeometries({
        coordinates: testCoordinates,
        elevationDeltaM: 103,
        elevationSource: 'open-meteo-srtm',
        exaggeration: 4,
        colorMode: 'elevation'
      });

      expect(g4x.maxScaledHeight).toBeGreaterThan(g1x.maxScaledHeight);
      expect(g4x.maxScaledHeight).toBeGreaterThanOrEqual(1.5);
    });

    it('keeps elevation flat (0.18) when elevationSource is unavailable', () => {
      const gFlat = buildCircuitGeometries({
        coordinates: testCoordinates,
        elevationDeltaM: null,
        elevationSource: 'unavailable',
        exaggeration: 4,
        colorMode: 'sectors'
      });

      expect(gFlat.maxScaledHeight).toBe(0.18);
    });

    it('provides valid pointAtT and tangentAtT lookups on the loop', () => {
      const result = buildCircuitGeometries({
        coordinates: testCoordinates,
        elevationDeltaM: 50,
        elevationSource: 'open-meteo-srtm',
        exaggeration: 2,
        colorMode: 'sectors'
      });

      const p0 = result.pointAtT(0);
      const pHalf = result.pointAtT(0.5);
      const pWrap = result.pointAtT(1.0);

      expect(Number.isFinite(p0.x)).toBe(true);
      expect(Number.isFinite(p0.y)).toBe(true);
      expect(Number.isFinite(p0.z)).toBe(true);

      expect(Number.isFinite(pHalf.x)).toBe(true);

      // In a closed loop, pointAtT(0) and pointAtT(1) coincide
      expect(p0.distanceTo(pWrap)).toBeLessThan(1e-3);

      const tan0 = result.tangentAtT(0);
      expect(tan0.length()).toBeCloseTo(1.0, 2);
    });
  });
});
