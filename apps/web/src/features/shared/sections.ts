import { SECTION_FEATURE } from '@openkey/core';
import type { BackupSection } from '@openkey/core';
import type { useT } from '../../i18n/i18n.js';

/** The parts of a backup by the names the rest of the site uses for them. */
export const sectionNames = (
  t: ReturnType<typeof useT>,
  sections: readonly BackupSection[],
): string =>
  sections
    .map((s) =>
      s === 'settings'
        ? t('nav.deviceSettings')
        : s === 'tft'
          ? t('nav.screen')
          : t(`feature.${SECTION_FEATURE[s]}`),
    )
    .join(', ') || t('common.none');
