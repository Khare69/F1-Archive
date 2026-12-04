import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  isValidPortraitUrl,
  normalizeThumbnailWidth,
  buildWikipediaTitleCandidates,
  selectTargetDrivers,
  DriverPortraitsMapSchema,
} from '../portraits';

describe('Driver Portraits ETL', () => {
  it('filters out SVG, flag, placeholder, and non-HTTP URLs', () => {
    expect(
      isValidPortraitUrl('https://upload.wikimedia.org/wikipedia/commons/thumb/1/11/Senna.jpg/320px-Senna.jpg')
    ).toBe(true);
    expect(isValidPortraitUrl('https://upload.wikimedia.org/wikipedia/commons/a/a4/Flag_of_the_UK.svg')).toBe(false);
    expect(isValidPortraitUrl('https://upload.wikimedia.org/wikipedia/commons/b/b4/Question_book-new.svg')).toBe(false);
    expect(isValidPortraitUrl('https://upload.wikimedia.org/wikipedia/commons/c/c1/No_image_available.png')).toBe(false);
    expect(isValidPortraitUrl('https://upload.wikimedia.org/wikipedia/commons/d/d2/Ambox_important.png')).toBe(false);
    expect(isValidPortraitUrl('https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Senna.jpg/250px-Senna.jpg')).toBe(false);
    expect(
      isValidPortraitUrl('https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Senna.jpg/250px-Senna.jpg?utm_source=en.wikipedia.org')
    ).toBe(false);
    expect(isValidPortraitUrl('')).toBe(false);
    expect(isValidPortraitUrl(null)).toBe(false);
  });

  it('normalizes Wikimedia thumbnail widths to <= 320px', () => {
    expect(
      normalizeThumbnailWidth('https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Verstappen.jpg/800px-Verstappen.jpg', 320)
    ).toBe('https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Verstappen.jpg/320px-Verstappen.jpg');
    expect(
      normalizeThumbnailWidth('https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Fangio.jpg/220px-Fangio.jpg', 320)
    ).toBe('https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Fangio.jpg/220px-Fangio.jpg');
  });

  it('builds Wikipedia title candidates including racing driver disambiguation', () => {
    expect(buildWikipediaTitleCandidates('Lewis Hamilton')).toEqual([
      'Lewis_Hamilton',
      'Lewis_Hamilton_(racing_driver)',
    ]);
  });

  it('selects all 2026 active drivers, champions, and top all-time winners', () => {
    const sample = [
      { id: 'd1', name: 'Active Rookie', wins: 0, championships: 0, starts: 5, isActive2026: true },
      { id: 'd2', name: 'Vintage Champ', wins: 5, championships: 1, starts: 30, isActive2026: false },
      { id: 'd3', name: 'Top Winner', wins: 50, championships: 0, starts: 200, isActive2026: false },
      { id: 'd4', name: 'Backmarker', wins: 0, championships: 0, starts: 1, isActive2026: false },
    ];
    const selected = selectTargetDrivers(sample, 1);
    const ids = selected.map((d) => d.id);
    expect(ids).toContain('d1');
    expect(ids).toContain('d2');
    expect(ids).toContain('d3');
    expect(ids).not.toContain('d4');
  });

  it('validates generated public/data/index/driver-portraits.json against Zod schema and size budget', () => {
    const filePath = path.resolve(process.cwd(), 'public/data/index/driver-portraits.json');
    expect(fs.existsSync(filePath)).toBe(true);
    const stats = fs.statSync(filePath);
    expect(stats.size).toBeLessThan(40 * 1024);

    const parsed = DriverPortraitsMapSchema.safeParse(JSON.parse(fs.readFileSync(filePath, 'utf-8')));
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(Object.keys(parsed.data).length).toBeGreaterThanOrEqual(80);
      for (const entry of Object.values(parsed.data)) {
        expect(isValidPortraitUrl(entry.url)).toBe(true);
        expect(entry.url.startsWith('https://upload.wikimedia.org/')).toBe(true);
        expect(entry.url).not.toContain('thumb.wikimedia.org');
        expect(entry.url).not.toContain('utm_source=');
      }
    }
  });
});
