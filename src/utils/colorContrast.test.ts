import { describe, it, expect } from 'vitest';
import { ensureReadableTextColor, getContrastRatio } from './colorContrast';

describe('colorContrast utilities', () => {
  it('lightens dark saturated blues to meet WCAG AA >= 4.5:1 on #0B0E14 and #11151E', () => {
    const darkBlues = ['#0808ef', '#005AFF', '#002D72', '#041E42'];

    for (const hex of darkBlues) {
      const readable = ensureReadableTextColor(hex);
      expect(getContrastRatio(readable, '#0B0E14')).toBeGreaterThanOrEqual(4.5);
      expect(getContrastRatio(readable, '#11151E')).toBeGreaterThanOrEqual(4.8);
    }
  });

  it('preserves already readable colors unchanged', () => {
    expect(ensureReadableTextColor('#00D2BE')).toBe('#00D2BE');
    expect(ensureReadableTextColor('#FF8000')).toBe('#FF8000');
    expect(ensureReadableTextColor('#FFD700')).toBe('#FFD700');
  });

  it('returns non-hex inputs safely unchanged', () => {
    expect(ensureReadableTextColor('rgb(255, 255, 255)')).toBe('rgb(255, 255, 255)');
  });
});
