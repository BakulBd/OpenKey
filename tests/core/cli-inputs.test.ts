import { describe, expect, it } from 'vitest';
import type { LayerId } from '@openkey/core';
import { integerOption, resolveLayer, settingsChange } from '../../tools/cli/src/inputs.js';

describe('CLI device options', () => {
  const layers = {
    getLayerIds: () => ['base', 'fn', 'layer2', 'layer3'] as const,
    getLayerLabel: (layer: LayerId) =>
      layer === 'layer2' ? 'Windows' : layer === 'layer3' ? 'Windows Fn' : 'Mac',
  };
  it('selects an exact layer or a unique label and rejects ambiguous inputs', () => {
    expect(resolveLayer(layers)).toBe('base');
    expect(resolveLayer(layers, 'Fn')).toBe('fn');
    expect(resolveLayer(layers, 'layer2')).toBe('layer2');
    expect(resolveLayer(layers, 'Windows Fn')).toBe('layer3');
    for (const invalid of ['layer4', 'layer1', 'Mac', '', 'mispelled'])
      expect(() => resolveLayer(layers, invalid)).toThrow(/layer/);
  });
  it('uses device-specific sleep options and preserves unrelated values', () => {
    const schema = { sleepTime: [{ label: '15 min', value: 900 }] };
    const cur = { sleepTime: 600, disableWinKey: true };
    expect(settingsChange(cur, schema, { sleep: '900', 'win-lock': 'off' })).toEqual({
      sleepTime: 900,
      disableWinKey: false,
    });
    expect(settingsChange(cur, schema, { sleep: '900' }).disableWinKey).toBe(true);
    for (const flags of [{ sleep: '3' }, { 'win-lock': 'of' }, { 'alt-tab-lock': 'yes' }, {}])
      expect(() => settingsChange(cur, schema, flags)).toThrow();
    expect(cur).toEqual({ sleepTime: 600, disableWinKey: true });
  });
  it('rejects malformed or out-of-range numbers before a write', () => {
    const range = { min: 0, max: 255 };
    for (const bad of ['', '-1', '3.5', 'Infinity', 'foo', '256'])
      expect(() => integerOption(bad, 'brightness', range)).toThrow(/brightness/);
    expect(integerOption('0', 'brightness', range)).toBe(0);
  });
});
