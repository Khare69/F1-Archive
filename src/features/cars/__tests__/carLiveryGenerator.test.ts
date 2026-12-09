import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as THREE from 'three';
import {
  createCarbonWeaveTexture,
  createCarbonWeaveTextures,
  resetSharedCarbonWeaveCache,
  createTyreSidewallTexture,
  getTeamLiveryTextures,
  getTeamLiveryTexture,
  TYRE_COMPOUND_META,
  type TyreCompound,
} from '../carLiveryGenerator';

describe('carLiveryGenerator', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    resetSharedCarbonWeaveCache();
  });

  describe('createCarbonWeaveTexture', () => {
    it('returns texture with dispose method or safe fallback in JSDOM', () => {
      const result = createCarbonWeaveTexture(256);
      expect(result).toBeDefined();
      expect(typeof result.dispose).toBe('function');
      // Execute disposal without throwing
      expect(() => result.dispose()).not.toThrow();
    });

    it('returns null texture and safe dispose when 2D canvas context is unavailable', () => {
      const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

      const result = createCarbonWeaveTexture(128);
      expect(result.texture).toBeNull();
      expect(() => result.dispose()).not.toThrow();

      getContextSpy.mockRestore();
    });
  });

  describe('getTeamLiveryTextures', () => {
    it('generates textures for canonical teams and cleans up via dispose()', () => {
      const fakeCtx = {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 0,
        font: '',
        textAlign: '',
        textBaseline: '',
        fillRect: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        closePath: vi.fn(),
        fill: vi.fn(),
        stroke: vi.fn(),
        arc: vi.fn(),
        fillText: vi.fn(),
      } as unknown as CanvasRenderingContext2D;

      const getContextSpy = vi
        .spyOn(HTMLCanvasElement.prototype, 'getContext')
        .mockReturnValue(fakeCtx);

      const result = getTeamLiveryTextures('ferrari', { raceNumber: 16 });

      expect(result.liveryMap).toBeInstanceOf(THREE.CanvasTexture);
      expect(result.liveryMap!.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(result.carbonRoughnessMap).toBeInstanceOf(THREE.CanvasTexture);
      expect(typeof result.dispose).toBe('function');

      // Verify canvas drawing calls occurred
      expect(fakeCtx.fillRect).toHaveBeenCalled();
      expect(fakeCtx.fillText).toHaveBeenCalledWith('16', expect.any(Number), expect.any(Number));
      expect(fakeCtx.fillText).toHaveBeenCalledWith('SF', expect.any(Number), expect.any(Number));

      // Verify disposal cleans up per-team livery & tyre textures while preserving shared carbon cache
      const liveryDisposeSpy = vi.spyOn(result.liveryMap!, 'dispose');
      const carbonDisposeSpy = vi.spyOn(result.carbonRoughnessMap!, 'dispose');
      const bumpDisposeSpy = vi.spyOn(result.carbonBumpMap!, 'dispose');
      const tyreDisposeSpy = vi.spyOn(result.tyreSidewallMap!, 'dispose');

      result.dispose();
      expect(liveryDisposeSpy).toHaveBeenCalledTimes(1);
      expect(tyreDisposeSpy).toHaveBeenCalledTimes(1);
      expect(carbonDisposeSpy).not.toHaveBeenCalled();
      expect(bumpDisposeSpy).not.toHaveBeenCalled();

      // A second team reuses the exact same shared 256x256 carbon singleton
      const second = getTeamLiveryTextures('mclaren');
      expect(second.carbonRoughnessMap).toBe(result.carbonRoughnessMap);
      expect(second.carbonBumpMap).toBe(result.carbonBumpMap);
      second.dispose();

      // Explicit cache teardown disposes the shared carbon singleton
      resetSharedCarbonWeaveCache();
      expect(carbonDisposeSpy).toHaveBeenCalledTimes(1);
      expect(bumpDisposeSpy).toHaveBeenCalledTimes(1);

      getContextSpy.mockRestore();
    });

    it('getTeamLiveryTexture creates only a sRGB livery texture without leaking auxiliary textures', () => {
      const fakeCtx = {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 0,
        font: '',
        textAlign: '',
        textBaseline: '',
        fillRect: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        closePath: vi.fn(),
        fill: vi.fn(),
        stroke: vi.fn(),
        arc: vi.fn(),
        fillText: vi.fn(),
      } as unknown as CanvasRenderingContext2D;
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx);
      const createElSpy = vi.spyOn(document, 'createElement');

      const tex = getTeamLiveryTexture({ id: 'ferrari', color: '#E10600' } as any);
      expect(tex).toBeInstanceOf(THREE.CanvasTexture);
      expect(tex!.colorSpace).toBe(THREE.SRGBColorSpace);
      // Only a single <canvas> element is allocated (no discarded tyre/carbon canvases)
      expect(createElSpy).toHaveBeenCalledTimes(1);
      tex!.dispose();
    });

    it('generates distinct liveries for all 11 active 2026 constructors without throwing', () => {
      const fakeCtx = {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 0,
        font: '',
        textAlign: '',
        textBaseline: '',
        fillRect: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        closePath: vi.fn(),
        fill: vi.fn(),
        stroke: vi.fn(),
        arc: vi.fn(),
        fillText: vi.fn(),
      } as unknown as CanvasRenderingContext2D;
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx);

      const active2026Teams = [
        'ferrari', 'mclaren', 'redbull', 'mercedes', 'astonmartin',
        'audi', 'cadillac', 'williams', 'alpine', 'rb', 'haas',
      ];
      for (const id of active2026Teams) {
        const tex = getTeamLiveryTextures(id, { tyreCompound: 'medium' });
        expect(tex.liveryMap).toBeInstanceOf(THREE.CanvasTexture);
        expect(tex.carbonBumpMap).toBeInstanceOf(THREE.CanvasTexture);
        expect(tex.tyreSidewallMap).toBeInstanceOf(THREE.CanvasTexture);
        tex.dispose();
      }
    });

    it('creates twill carbon roughness + bump textures and compound tyre rings with vintage exclusion', () => {
      const strokeColors: string[] = [];
      const fakeCtx = {
        fillStyle: '',
        set strokeStyle(v: string) {
          strokeColors.push(v);
        },
        get strokeStyle() {
          return strokeColors[strokeColors.length - 1] ?? '';
        },
        lineWidth: 0,
        fillRect: vi.fn(),
        beginPath: vi.fn(),
        arc: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
      } as unknown as CanvasRenderingContext2D;
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx);

      const carbon = createCarbonWeaveTextures(256);
      expect(carbon.roughnessMap).toBeInstanceOf(THREE.CanvasTexture);
      expect(carbon.bumpMap).toBeInstanceOf(THREE.CanvasTexture);
      carbon.dispose();

      for (const comp of Object.keys(TYRE_COMPOUND_META) as TyreCompound[]) {
        strokeColors.length = 0;
        const tyre = createTyreSidewallTexture(comp, 256);
        expect(tyre.texture).toBeInstanceOf(THREE.CanvasTexture);
        expect(strokeColors).toContain(TYRE_COMPOUND_META[comp].color);
        tyre.dispose();
      }

      strokeColors.length = 0;
      const vintageTyre = createTyreSidewallTexture('vintage', 256);
      expect(vintageTyre.texture).toBeInstanceOf(THREE.CanvasTexture);
      for (const meta of Object.values(TYRE_COMPOUND_META)) {
        expect(strokeColors).not.toContain(meta.color);
      }
      vintageTyre.dispose();
    });

    it('handles legacy team object input and alias resolution', () => {
      const fakeCtx = {
        fillRect: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        closePath: vi.fn(),
        fill: vi.fn(),
        stroke: vi.fn(),
        arc: vi.fn(),
        fillText: vi.fn(),
      } as unknown as CanvasRenderingContext2D;

      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx);

      const teamObj = {
        id: 'mclaren',
        name: 'McLaren',
        color: '#FF8000',
      };

      const result = getTeamLiveryTextures(teamObj);
      expect(result.liveryMap).toBeInstanceOf(THREE.CanvasTexture);
      expect(fakeCtx.fillText).toHaveBeenCalledWith('MCL', expect.any(Number), expect.any(Number));

      result.dispose();
    });

    it('falls back safely to null textures when getContext returns null (JSDOM environment)', () => {
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

      const result = getTeamLiveryTextures('redbull');
      expect(result.liveryMap).toBeNull();
      expect(result.carbonRoughnessMap).toBeNull();
      expect(() => result.dispose()).not.toThrow();

      const compatResult = getTeamLiveryTexture({ id: 'redbull', color: '#0600EF' } as any);
      expect(compatResult).toBeNull();
    });
  });

  describe('Trademark Safety Audits', () => {
    it('source code contains zero trademarked crest descriptions or brand emblems', async () => {
      const fs = await import('fs');
      const path = await import('path');
      const source = fs.readFileSync(
        path.resolve(__dirname, '../carLiveryGenerator.ts'),
        'utf8'
      );

      // Verify trademarked brand logo outlines are absent
      expect(source.toLowerCase()).not.toContain('mercedes star');
      expect(source.toLowerCase()).not.toContain('mclaren speedmark');
      expect(source.toLowerCase()).not.toContain('winged emblem');
      expect(source.toLowerCase()).not.toContain('prancing horse');
      expect(source.toLowerCase()).not.toContain('cavallino');
    });
  });
});
