import { describe, expect, it } from 'vitest';
import { modelName } from '../../apps/web/src/lib/model-name.js';

describe('model name from a wireless entry', () => {
  it.each([
    ['AK820 MAX BT5.0', 'AK820 MAX'],
    ['AULA F99 5.0', 'AULA F99'],
    ['AJAZZ AK820 MAX 2.4G', 'AJAZZ AK820 MAX'],
    ['RK-R75 BT5.0', 'RK-R75'],
    ['Keychron K2', 'Keychron K2'],
  ])('%s → %s', (listed, model) => expect(modelName(listed)).toBe(model));
});
