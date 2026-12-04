/**
 * WCAG 2.1 Color Contrast & Readability Helpers
 * Preserves raw team/driver colors for fills, borders, and 3D paint while
 * lightening dark saturated hues along HSL lightness when rendered as foreground text.
 */

const DEFAULT_DARK_SURFACE = '#11151E';
const MIN_TEXT_CONTRAST = 5.0; // Ensures >= 4.8:1 on #11151E and >= 4.5:1 on #181D28 / #0f172a

interface RGB {
  r: number;
  g: number;
  b: number;
}

export function parseHexColor(hex: string): RGB | null {
  if (typeof hex !== 'string') return null;
  const trimmed = hex.trim();
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(trimmed);
  if (!match) return null;

  let digits = match[1];
  if (digits.length === 3) {
    digits = digits
      .split('')
      .map((c) => c + c)
      .join('');
  }

  return {
    r: parseInt(digits.slice(0, 2), 16),
    g: parseInt(digits.slice(2, 4), 16),
    b: parseInt(digits.slice(4, 6), 16),
  };
}

function rgbToHex({ r, g, b }: RGB): string {
  const toHex = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function linearizeChannel(channel8Bit: number): number {
  const srgb = channel8Bit / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

export function getRelativeLuminance(hex: string): number {
  const rgb = parseHexColor(hex);
  if (!rgb) return 0;
  return (
    0.2126 * linearizeChannel(rgb.r) +
    0.7152 * linearizeChannel(rgb.g) +
    0.0722 * linearizeChannel(rgb.b)
  );
}

export function getContrastRatio(foregroundHex: string, backgroundHex = DEFAULT_DARK_SURFACE): number {
  const l1 = getRelativeLuminance(foregroundHex);
  const l2 = getRelativeLuminance(backgroundHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function rgbToHsl({ r, g, b }: RGB): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) {
    return { h: 0, s: 0, l };
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;

  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }
  h /= 6;

  return { h, s, l };
}

function hslToRgb(h: number, s: number, l: number): RGB {
  if (s === 0) {
    const gray = Math.round(l * 255);
    return { r: gray, g: gray, b: gray };
  }

  const hue2rgb = (p: number, q: number, t: number): number => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;

  return {
    r: Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    g: Math.round(hue2rgb(p, q, h) * 255),
    b: Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  };
}

/**
 * Returns a WCAG-readable foreground hex color against dark telemetry surfaces (#11151E / #0B0E14).
 * Lightens dark blues, reds, and purples along HSL lightness until contrast >= 4.8:1 against #11151E.
 */
export function ensureReadableTextColor(hex: string, backgroundHex = DEFAULT_DARK_SURFACE): string {
  const rgb = parseHexColor(hex);
  if (!rgb) return hex;

  if (getContrastRatio(hex, backgroundHex) >= MIN_TEXT_CONTRAST) {
    return hex;
  }

  const { h, s, l } = rgbToHsl(rgb);
  let low = l;
  let high = 0.96;
  let bestHex = '#F4F6FA';

  for (let i = 0; i < 18; i++) {
    const mid = (low + high) / 2;
    const candidate = rgbToHex(hslToRgb(h, s, mid));
    if (getContrastRatio(candidate, backgroundHex) >= MIN_TEXT_CONTRAST) {
      bestHex = candidate;
      high = mid;
    } else {
      low = mid;
    }
  }

  return bestHex;
}
