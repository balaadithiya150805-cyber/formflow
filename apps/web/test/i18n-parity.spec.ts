import en from '../src/i18n/en.json';
import hi from '../src/i18n/hi.json';
import ta from '../src/i18n/ta.json';

function flatten(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(out, flatten(value as Record<string, unknown>, fullKey));
    } else {
      out[fullKey] = typeof value === 'string' ? value : '';
    }
  }
  return out;
}

function extractPlaceholders(text: string): string[] {
  const matches = text.match(/\{\{\s*[^}]+\s*\}\}/g) ?? [];
  return matches.map((m) => m.replace(/\s+/g, '')).sort();
}

describe('i18n translation parity (en / ta / hi)', () => {
  const enFlat = flatten(en);
  const taFlat = flatten(ta);
  const hiFlat = flatten(hi);

  it('has identical key sets across en.json, ta.json, and hi.json', () => {
    const enKeys = Object.keys(enFlat).sort();
    expect(Object.keys(taFlat).sort()).toEqual(enKeys);
    expect(Object.keys(hiFlat).sort()).toEqual(enKeys);
  });

  it('has no empty or whitespace-only values and preserves {{...}} placeholders', () => {
    for (const [key, enVal] of Object.entries(enFlat)) {
      expect(enVal.trim().length).toBeGreaterThan(0);
      expect(taFlat[key]?.trim().length).toBeGreaterThan(0);
      expect(hiFlat[key]?.trim().length).toBeGreaterThan(0);

      const enPlaceholders = extractPlaceholders(enVal);
      expect(extractPlaceholders(taFlat[key] ?? '')).toEqual(enPlaceholders);
      expect(extractPlaceholders(hiFlat[key] ?? '')).toEqual(enPlaceholders);
    }
  });
});
