import * as THREE from 'three';
import type { Team } from '../../types/f1';
import {
  resolveCanonicalTeamId,
  CONSTRUCTOR_EMBLEMS,
  type ConstructorEmblemConfig,
} from '../../components/FallbackImage/constructorEmblems';

export type TeamLike =
  | Team
  | { id: string; color?: string; name?: string; [key: string]: unknown }
  | string;

export type TyreCompound = 'soft' | 'medium' | 'hard' | 'inter' | 'wet';

export const TYRE_COMPOUND_META: Record<
  TyreCompound,
  { label: string; short: string; color: string }
> = {
  soft: { label: 'Soft (C5)', short: 'S', color: '#E10600' },
  medium: { label: 'Medium (C3)', short: 'M', color: '#FFD300' },
  hard: { label: 'Hard (C1)', short: 'H', color: '#F0F0F0' },
  inter: { label: 'Intermediate', short: 'I', color: '#39B54A' },
  wet: { label: 'Full Wet', short: 'W', color: '#0090FF' },
};

export interface GeneratedLiveryTextures {
  liveryMap: THREE.CanvasTexture | null;
  carbonRoughnessMap: THREE.CanvasTexture | null;
  carbonBumpMap?: THREE.CanvasTexture | null;
  tyreSidewallMap?: THREE.CanvasTexture | null;
  dispose: () => void;
}

export interface LiveryGeneratorOptions {
  raceNumber?: number;
  width?: number;
  height?: number;
  tyreCompound?: TyreCompound | 'vintage';
  eraId?: string;
}

interface LiveryStyleSpec {
  id: string;
  primary: string;
  secondary: string;
  accent: string;
  stripeColor: string;
  monogram: string;
  defaultNumber: string;
  pattern: 'wedge' | 'chevron' | 'ribbon' | 'heritage' | 'tribar' | 'slash';
}

const TEAM_LIVERY_STYLES: Record<string, Partial<LiveryStyleSpec>> = {
  ferrari: {
    primary: '#D40023',
    secondary: '#FFF200',
    accent: '#FFFFFF',
    stripeColor: '#0A0D14',
    defaultNumber: '16',
    pattern: 'heritage',
  },
  mclaren: {
    primary: '#FF8000',
    secondary: '#12151C',
    accent: '#47C7FC',
    stripeColor: '#1B202B',
    defaultNumber: '04',
    pattern: 'wedge',
  },
  redbull: {
    primary: '#162856',
    secondary: '#E10600',
    accent: '#FFD300',
    stripeColor: '#0C1736',
    defaultNumber: '01',
    pattern: 'slash',
  },
  mercedes: {
    primary: '#141920',
    secondary: '#C4CAD2',
    accent: '#00D2BE',
    stripeColor: '#27F4D2',
    defaultNumber: '63',
    pattern: 'ribbon',
  },
  astonmartin: {
    primary: '#00594F',
    secondary: '#CEDC00',
    accent: '#FFFFFF',
    stripeColor: '#003C35',
    defaultNumber: '14',
    pattern: 'ribbon',
  },
  audi: {
    primary: '#8B919A',
    secondary: '#E52320',
    accent: '#12151B',
    stripeColor: '#1B1F27',
    defaultNumber: '27',
    pattern: 'slash',
  },
  cadillac: {
    primary: '#161A22',
    secondary: '#C5A059',
    accent: '#0072CE',
    stripeColor: '#D92B2B',
    defaultNumber: '11',
    pattern: 'tribar',
  },
  williams: {
    primary: '#005AFF',
    secondary: '#00A0DE',
    accent: '#FFFFFF',
    stripeColor: '#041E42',
    defaultNumber: '23',
    pattern: 'chevron',
  },
  alpine: {
    primary: '#0078D7',
    secondary: '#FF70B8',
    accent: '#FFFFFF',
    stripeColor: '#0C192E',
    defaultNumber: '10',
    pattern: 'wedge',
  },
  haas: {
    primary: '#ECEFF4',
    secondary: '#E10600',
    accent: '#151922',
    stripeColor: '#12151C',
    defaultNumber: '87',
    pattern: 'tribar',
  },
  rb: {
    primary: '#1E5BC6',
    secondary: '#FFFFFF',
    accent: '#E10600',
    stripeColor: '#0E2D6B',
    defaultNumber: '22',
    pattern: 'chevron',
  },
  lotus: {
    primary: '#004225',
    secondary: '#FFCC00',
    accent: '#FFFFFF',
    stripeColor: '#002816',
    defaultNumber: '12',
    pattern: 'heritage',
  },
  brawn: {
    primary: '#F4F6F9',
    secondary: '#D8FF00',
    accent: '#11141B',
    stripeColor: '#1D222B',
    defaultNumber: '22',
    pattern: 'ribbon',
  },
  benetton: {
    primary: '#009944',
    secondary: '#00B2E2',
    accent: '#FFD300',
    stripeColor: '#0A3B28',
    defaultNumber: '05',
    pattern: 'tribar',
  },
  sauber: {
    primary: '#161B22',
    secondary: '#52E252',
    accent: '#FFFFFF',
    stripeColor: '#0B0E14',
    defaultNumber: '77',
    pattern: 'wedge',
  },
  renault: {
    primary: '#FFD800',
    secondary: '#14171F',
    accent: '#FFFFFF',
    stripeColor: '#0C0E14',
    defaultNumber: '05',
    pattern: 'slash',
  },
  tyrrell: {
    primary: '#0038A8',
    secondary: '#FFFFFF',
    accent: '#D8E2F2',
    stripeColor: '#002166',
    defaultNumber: '03',
    pattern: 'heritage',
  },
  jordan: {
    primary: '#F5C400',
    secondary: '#12141A',
    accent: '#E10600',
    stripeColor: '#1B1F2A',
    defaultNumber: '08',
    pattern: 'wedge',
  },
};

function makeRepeatTexture(canvas: HTMLCanvasElement, repeatX: number, repeatY: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function draw2x2TwillPattern(
  ctx: CanvasRenderingContext2D,
  size: number,
  lightTone: string,
  midTone: string,
  darkTone: string,
  baseTone: string
): void {
  ctx.fillStyle = baseTone;
  ctx.fillRect(0, 0, size, size);

  const cell = 8;
  const half = cell / 2;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const shift = ((x / cell + y / cell) % 2) === 0;
      if (shift) {
        ctx.fillStyle = lightTone;
        ctx.fillRect(x, y, cell, half);
        ctx.fillStyle = darkTone;
        ctx.fillRect(x, y + half, cell, half);
      } else {
        ctx.fillStyle = midTone;
        ctx.fillRect(x, y, half, cell);
        ctx.fillStyle = baseTone;
        ctx.fillRect(x + half, y, half, cell);
      }
    }
  }
}

let sharedCarbon256: {
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} | null = null;

/**
 * Clears the shared 256x256 carbon weave singleton (used on full app teardown or test reset).
 */
export function resetSharedCarbonWeaveCache(): void {
  if (sharedCarbon256) {
    sharedCarbon256.roughnessMap.dispose();
    sharedCarbon256.bumpMap.dispose();
    sharedCarbon256 = null;
  }
}

/**
 * Generates seamless 2x2 twill carbon fiber roughness and bump maps.
 * Caches the default 256x256 set as a shared singleton so single-team unmounts
 * do not dispose shared carbon textures.
 */
export function createCarbonWeaveTextures(size = 256): {
  roughnessMap: THREE.CanvasTexture | null;
  bumpMap: THREE.CanvasTexture | null;
  dispose: () => void;
} {
  if (size === 256 && sharedCarbon256) {
    return {
      roughnessMap: sharedCarbon256.roughnessMap,
      bumpMap: sharedCarbon256.bumpMap,
      dispose: () => {},
    };
  }

  if (typeof document === 'undefined') {
    return { roughnessMap: null, bumpMap: null, dispose: () => {} };
  }

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bumpCtx = bumpCanvas.getContext('2d');

  if (!roughCtx || !bumpCtx) {
    return { roughnessMap: null, bumpMap: null, dispose: () => {} };
  }

  draw2x2TwillPattern(roughCtx, size, '#3C4252', '#2B303D', '#181B24', '#14171E');
  draw2x2TwillPattern(bumpCtx, size, '#DCDCDC', '#A8A8A8', '#484848', '#2A2A2A');

  const roughnessMap = makeRepeatTexture(roughCanvas, 18, 18);
  const bumpMap = makeRepeatTexture(bumpCanvas, 18, 18);

  if (size === 256) {
    sharedCarbon256 = { roughnessMap, bumpMap };
    return {
      roughnessMap,
      bumpMap,
      dispose: () => {},
    };
  }

  return {
    roughnessMap,
    bumpMap,
    dispose: () => {
      roughnessMap.dispose();
      bumpMap.dispose();
    },
  };
}

/**
 * Backward-compatible single roughness texture helper.
 */
export function createCarbonWeaveTexture(size = 256): {
  texture: THREE.CanvasTexture | null;
  dispose: () => void;
} {
  if (typeof document === 'undefined') {
    return { texture: null, dispose: () => {} };
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { texture: null, dispose: () => {} };
  }

  draw2x2TwillPattern(ctx, size, '#3C4252', '#2B303D', '#181B24', '#14171E');
  const texture = makeRepeatTexture(canvas, 18, 18);
  return {
    texture,
    dispose: () => texture.dispose(),
  };
}

/**
 * Generates a procedural tyre sidewall texture with radial compound ring or vintage unmarked rubber.
 */
export function createTyreSidewallTexture(
  compound: TyreCompound | 'vintage' = 'soft',
  size = 512
): {
  texture: THREE.CanvasTexture | null;
  dispose: () => void;
} {
  if (typeof document === 'undefined') {
    return { texture: null, dispose: () => {} };
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { texture: null, dispose: () => {} };
  }

  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = '#111216';
  ctx.fillRect(0, 0, size, size);

  // Subtle radial sidewall ribbing
  ctx.strokeStyle = '#191C22';
  ctx.lineWidth = Math.max(1.5, size * 0.004);
  const ribs = 24;
  for (let i = 0; i < ribs; i++) {
    const ang = (i / ribs) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * size * 0.22, cy + Math.sin(ang) * size * 0.22);
    ctx.lineTo(cx + Math.cos(ang) * size * 0.46, cy + Math.sin(ang) * size * 0.46);
    ctx.stroke();
  }

  // Subtle concentric tread shoulder rings
  ctx.strokeStyle = '#1B1E25';
  ctx.lineWidth = Math.max(2, size * 0.01);
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.43, 0, Math.PI * 2);
  ctx.stroke();

  if (compound !== 'vintage') {
    const ringColor = TYRE_COMPOUND_META[compound].color;
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = Math.max(4, size * 0.032);
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.34, 0, Math.PI * 2);
    ctx.stroke();

    // Inner clean rim accent
    ctx.strokeStyle = '#242934';
    ctx.lineWidth = Math.max(2, size * 0.01);
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.26, 0, Math.PI * 2);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;

  return {
    texture,
    dispose: () => texture.dispose(),
  };
}

function resolveTeamPalette(teamIdOrTeam: TeamLike): LiveryStyleSpec {
  const id = typeof teamIdOrTeam === 'string' ? teamIdOrTeam : teamIdOrTeam.id;
  const canonicalId = resolveCanonicalTeamId(id) ?? id.toLowerCase().replace(/[^a-z0-9]/g, '');
  const emblem: ConstructorEmblemConfig | undefined = CONSTRUCTOR_EMBLEMS[canonicalId];
  const override = TEAM_LIVERY_STYLES[canonicalId];

  const basePrimary =
    override?.primary ??
    emblem?.primaryColor ??
    (typeof teamIdOrTeam !== 'string' && teamIdOrTeam.color ? teamIdOrTeam.color : '#E10600');
  const baseSecondary = override?.secondary ?? emblem?.secondaryColor ?? '#FFFFFF';
  const baseAccent = override?.accent ?? emblem?.accentColor ?? '#00D2FF';

  return {
    id: canonicalId,
    primary: basePrimary,
    secondary: baseSecondary,
    accent: baseAccent,
    stripeColor: override?.stripeColor ?? '#12151C',
    monogram: emblem?.monogram ?? (id.slice(0, 3).toUpperCase() || 'F1'),
    defaultNumber: override?.defaultNumber ?? '01',
    pattern: override?.pattern ?? 'chevron',
  };
}

function drawTeamPattern(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  s: LiveryStyleSpec
): void {
  // Primary painted base
  ctx.fillStyle = s.primary;
  ctx.fillRect(0, 0, w, h);

  // Subtle underfloor/spine dark technical contrast band
  ctx.fillStyle = s.stripeColor;
  ctx.fillRect(0, 0, w, h * 0.1);
  ctx.fillRect(0, h * 0.9, w, h * 0.1);

  if (s.pattern === 'wedge') {
    // Speed-wedge diagonal fade (McLaren / Alpine / Sauber / Jordan)
    ctx.fillStyle = s.secondary;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.14);
    ctx.lineTo(w * 0.62, h * 0.34);
    ctx.lineTo(w * 0.48, h * 0.5);
    ctx.lineTo(0, h * 0.44);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, h * 0.86);
    ctx.lineTo(w * 0.62, h * 0.66);
    ctx.lineTo(w * 0.48, h * 0.5);
    ctx.lineTo(0, h * 0.56);
    ctx.closePath();
    ctx.fill();
  } else if (s.pattern === 'slash') {
    // Bold diagonal geometric slash (Red Bull / Audi / Renault)
    ctx.fillStyle = s.secondary;
    ctx.beginPath();
    ctx.moveTo(w * 0.24, 0);
    ctx.lineTo(w * 0.46, 0);
    ctx.lineTo(w * 0.72, h);
    ctx.lineTo(w * 0.5, h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = s.accent;
    ctx.beginPath();
    ctx.moveTo(w * 0.47, 0);
    ctx.lineTo(w * 0.51, 0);
    ctx.lineTo(w * 0.77, h);
    ctx.lineTo(w * 0.73, h);
    ctx.closePath();
    ctx.fill();
  } else if (s.pattern === 'ribbon') {
    // Flow ribbon (Mercedes / Aston Martin / Brawn)
    ctx.fillStyle = s.secondary;
    ctx.beginPath();
    ctx.moveTo(w * 0.08, h * 0.24);
    ctx.lineTo(w * 0.92, h * 0.4);
    ctx.lineTo(w * 0.92, h * 0.46);
    ctx.lineTo(w * 0.08, h * 0.32);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(w * 0.08, h * 0.76);
    ctx.lineTo(w * 0.92, h * 0.6);
    ctx.lineTo(w * 0.92, h * 0.54);
    ctx.lineTo(w * 0.08, h * 0.68);
    ctx.closePath();
    ctx.fill();
  } else if (s.pattern === 'tribar') {
    // Tri-bar motorsport stripes (Cadillac / Haas / Benetton)
    const bands = [s.secondary, s.accent, s.stripeColor];
    bands.forEach((col, idx) => {
      const y = h * (0.38 + idx * 0.08);
      ctx.fillStyle = col;
      ctx.fillRect(0, y, w, h * 0.055);
    });
  } else if (s.pattern === 'chevron') {
    // Aero chevrons (Williams / Racing Bulls)
    ctx.fillStyle = s.secondary;
    ctx.beginPath();
    ctx.moveTo(w * 0.18, h * 0.18);
    ctx.lineTo(w * 0.82, h * 0.42);
    ctx.lineTo(w * 0.82, h * 0.58);
    ctx.lineTo(w * 0.18, h * 0.82);
    ctx.lineTo(w * 0.36, h * 0.5);
    ctx.closePath();
    ctx.fill();
  } else {
    // Heritage double pinstripe (Ferrari / Lotus / Tyrrell)
    ctx.fillStyle = s.secondary;
    ctx.fillRect(w * 0.06, h * 0.22, w * 0.88, h * 0.032);
    ctx.fillRect(w * 0.06, h * 0.748, w * 0.88, h * 0.032);
  }

  // Crisp accent pinstripes
  ctx.strokeStyle = s.accent;
  ctx.lineWidth = Math.max(4, w * 0.008);
  ctx.beginPath();
  ctx.moveTo(w * 0.08, h * 0.18);
  ctx.lineTo(w * 0.9, h * 0.34);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(w * 0.08, h * 0.82);
  ctx.lineTo(w * 0.9, h * 0.66);
  ctx.stroke();

  // Center carbon spine
  ctx.fillStyle = '#0B0E14';
  ctx.fillRect(w * 0.2, h * 0.475, w * 0.6, h * 0.05);
}

function createLiveryCanvasTexture(
  teamIdOrTeam: TeamLike,
  options: LiveryGeneratorOptions = {}
): THREE.CanvasTexture | null {
  const { raceNumber, width = 1024, height = 1024 } = options;

  if (typeof document === 'undefined') {
    return null;
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  const style = resolveTeamPalette(teamIdOrTeam);
  const numberLabel = raceNumber !== undefined ? String(raceNumber) : style.defaultNumber;

  drawTeamPattern(ctx, width, height, style);

  // Driver number roundel
  const roundelX = width * 0.34;
  const roundelY = height * 0.5;
  const roundelR = Math.min(width, height) * 0.095;

  ctx.fillStyle = style.secondary;
  ctx.beginPath();
  ctx.arc(roundelX, roundelY, roundelR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#0A0D14';
  ctx.beginPath();
  ctx.arc(roundelX, roundelY, roundelR * 0.86, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${Math.round(roundelR * 0.92)}px "Titillium Web", "Arial Black", sans-serif`;
  ctx.fillText(numberLabel, roundelX, roundelY);

  // Monogram nose badge
  const noseX = width * 0.82;
  const noseY = height * 0.5;
  const noseR = Math.min(width, height) * 0.055;

  ctx.fillStyle = style.accent;
  ctx.beginPath();
  ctx.arc(noseX, noseY, noseR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#090B10';
  ctx.beginPath();
  ctx.arc(noseX, noseY, noseR * 0.85, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `bold ${Math.round(noseR * 0.6)}px "Titillium Web", sans-serif`;
  ctx.fillText(style.monogram, noseX, noseY + 1);

  // Technical stencil line
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.font = `bold ${Math.max(12, Math.round(width * 0.014))}px monospace`;
  ctx.fillText('F1 // ARCHIVE', width * 0.58, height * 0.5);

  const liveryMap = new THREE.CanvasTexture(canvas);
  liveryMap.colorSpace = THREE.SRGBColorSpace;
  liveryMap.wrapS = THREE.RepeatWrapping;
  liveryMap.wrapT = THREE.RepeatWrapping;
  liveryMap.generateMipmaps = true;
  liveryMap.minFilter = THREE.LinearMipmapLinearFilter;
  liveryMap.magFilter = THREE.LinearFilter;
  liveryMap.anisotropy = 8;
  liveryMap.needsUpdate = true;
  return liveryMap;
}

/**
 * Generates trademark-safe broadcast-grade procedural motorsport liveries,
 * twill carbon fiber maps, and compound tyre sidewall textures.
 */
export function getTeamLiveryTextures(
  teamIdOrTeam: TeamLike,
  options: LiveryGeneratorOptions = {}
): GeneratedLiveryTextures {
  const { tyreCompound = 'soft', eraId } = options;
  const liveryMap = createLiveryCanvasTexture(teamIdOrTeam, options);

  if (!liveryMap) {
    return {
      liveryMap: null,
      carbonRoughnessMap: null,
      carbonBumpMap: null,
      tyreSidewallMap: null,
      dispose: () => {},
    };
  }

  const carbon = createCarbonWeaveTextures(256);
  const effectiveCompound = eraId === '1950s_front_engine' ? 'vintage' : tyreCompound;
  const tyre = createTyreSidewallTexture(effectiveCompound, 512);

  return {
    liveryMap,
    carbonRoughnessMap: carbon.roughnessMap,
    carbonBumpMap: carbon.bumpMap,
    tyreSidewallMap: tyre.texture,
    dispose: () => {
      liveryMap.dispose();
      carbon.dispose();
      tyre.dispose();
    },
  };
}

/**
 * Backward compatibility helper returning only the livery texture (without leaking auxiliary textures).
 */
export function getTeamLiveryTexture(team: Team): THREE.CanvasTexture | null {
  return createLiveryCanvasTexture(team);
}
