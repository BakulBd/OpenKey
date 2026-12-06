import { DAREU_VID, HS_REPORT_ID, TG_REPORT_ID } from './constants.js';

export interface DareuTgModel {
  productId: number;
  model: string;
  /** Dareu FwType: `0` = TG wired mechanical, `6` = TG RT magnetic, `1` = HiSilicon (report 10). */
  fwType: 0 | 1 | 6;
  keys: number;
  hallEffect: boolean;
}

/**
 * Dareu keyboards using the TG / HS 64-byte feature-report protocol (`VID 0x260D`),
 * extracted from Dareu's official All-in-One WEB driver (`dr.dareu.com/products/<PID>/<PID>.json`).
 */
export const DAREU_TG_MODELS: readonly DareuTgModel[] = [
  { productId: 0x0101, model: 'EK75', fwType: 0, keys: 83, hallEffect: false },
  { productId: 0x0103, model: 'CK87 MAX', fwType: 6, keys: 87, hallEffect: true },
  { productId: 0x0105, model: 'EK87RT WP', fwType: 6, keys: 87, hallEffect: true },
  { productId: 0x0106, model: 'EK108 RT', fwType: 6, keys: 108, hallEffect: true },
  { productId: 0x0107, model: 'EK75 RT', fwType: 6, keys: 83, hallEffect: true },
  { productId: 0x0113, model: 'VICTOR HE', fwType: 6, keys: 83, hallEffect: true },
  { productId: 0x0115, model: 'EK75 RT', fwType: 6, keys: 83, hallEffect: true },
  { productId: 0x0117, model: 'COOL 60 / EK60 HE', fwType: 6, keys: 61, hallEffect: true },
  { productId: 0x0119, model: 'COOL 60 / EK60 HE', fwType: 6, keys: 61, hallEffect: true },
  { productId: 0x0123, model: 'COOL 60 / EK60 HE', fwType: 6, keys: 61, hallEffect: true },
  { productId: 0x0124, model: 'CK75 PRO', fwType: 6, keys: 83, hallEffect: true },
  { productId: 0x0126, model: 'Yingren 68 HE', fwType: 6, keys: 68, hallEffect: true },
  { productId: 0x0127, model: 'COOL 60 / EK60 HE', fwType: 6, keys: 61, hallEffect: true },
  { productId: 0x0129, model: 'CK75', fwType: 6, keys: 81, hallEffect: true },
  { productId: 0x0131, model: 'EK75 RT', fwType: 6, keys: 83, hallEffect: true },
  { productId: 0x0132, model: 'EK75 RT', fwType: 6, keys: 83, hallEffect: true },
  { productId: 0x0136, model: 'A98 RT', fwType: 6, keys: 97, hallEffect: true },
  { productId: 0x0139, model: 'CK100', fwType: 6, keys: 99, hallEffect: true },
  { productId: 0x0140, model: 'CK98 MAX', fwType: 6, keys: 97, hallEffect: true },
  { productId: 0x0150, model: 'EK81 MAX', fwType: 0, keys: 81, hallEffect: false },
  { productId: 0x0152, model: 'CK75 PRO', fwType: 6, keys: 83, hallEffect: true },
  { productId: 0x0161, model: 'COOL 98', fwType: 0, keys: 97, hallEffect: false },
  { productId: 0x0163, model: 'DK108 PRO', fwType: 0, keys: 108, hallEffect: false },
  { productId: 0x0164, model: 'CK100', fwType: 6, keys: 99, hallEffect: true },
  { productId: 0x0165, model: 'CK98 MAX', fwType: 6, keys: 97, hallEffect: true },
  { productId: 0x0166, model: 'CK98 Ultra', fwType: 6, keys: 97, hallEffect: true },
  { productId: 0x0167, model: 'DK87 PRO', fwType: 0, keys: 87, hallEffect: false },
  { productId: 0x0169, model: 'CK87 MAX', fwType: 6, keys: 87, hallEffect: true },
  { productId: 0x0170, model: 'EK815 MAX', fwType: 0, keys: 100, hallEffect: false },
  { productId: 0x0174, model: 'CK75 PRO', fwType: 6, keys: 80, hallEffect: true },
  { productId: 0x0175, model: 'A68', fwType: 6, keys: 68, hallEffect: true },
  { productId: 0x0178, model: 'FK98', fwType: 0, keys: 97, hallEffect: false },
  { productId: 0x0179, model: 'EK108 RT', fwType: 6, keys: 108, hallEffect: true },
  { productId: 0x0180, model: 'EK87RT WP', fwType: 6, keys: 87, hallEffect: true },
  { productId: 0x0187, model: 'CK75 PRO', fwType: 6, keys: 80, hallEffect: true },
  { productId: 0x0188, model: 'Lieguang 75', fwType: 6, keys: 80, hallEffect: true },
  { productId: 0x0191, model: 'COOL 98 HE', fwType: 6, keys: 97, hallEffect: true },
  { productId: 0x0192, model: 'CK75 PRO', fwType: 6, keys: 80, hallEffect: true },
  { productId: 0x0193, model: 'CK75', fwType: 6, keys: 81, hallEffect: true },
  { productId: 0x0194, model: 'CK98 Ultra', fwType: 6, keys: 97, hallEffect: true },
  { productId: 0x0195, model: 'CK98 Ultra', fwType: 6, keys: 97, hallEffect: true },
  { productId: 0x0196, model: 'CK98 Ultra', fwType: 6, keys: 97, hallEffect: true },
  { productId: 0x0198, model: 'COOL 60 / EK60 HE', fwType: 6, keys: 61, hallEffect: true },
  { productId: 0x0199, model: 'COOL 60 / EK60 HE', fwType: 6, keys: 61, hallEffect: true },
  { productId: 0x0201, model: 'CK75', fwType: 6, keys: 81, hallEffect: true },
  { productId: 0x0202, model: 'FLEX 75', fwType: 0, keys: 82, hallEffect: false },
  { productId: 0x0205, model: 'CK100', fwType: 6, keys: 99, hallEffect: true },
  { productId: 0x0206, model: 'A104 PRO 8K V2', fwType: 0, keys: 104, hallEffect: false },
  { productId: 0x0208, model: 'CK98 MAX', fwType: 6, keys: 97, hallEffect: true },
  { productId: 0x0209, model: 'CK98 Ultra', fwType: 6, keys: 97, hallEffect: true },
  { productId: 0x0210, model: 'FLEX 87', fwType: 1, keys: 87, hallEffect: false },
  { productId: 0x0214, model: 'COOL 60 / EK60 HE', fwType: 6, keys: 61, hallEffect: true },
  { productId: 0x0216, model: 'CK98 Ultra', fwType: 6, keys: 97, hallEffect: true },
  { productId: 0x0223, model: 'CK75', fwType: 6, keys: 81, hallEffect: true },
  { productId: 0x0224, model: 'CK100', fwType: 6, keys: 99, hallEffect: true },
  { productId: 0x0229, model: 'COOL 60 / EK60 HE', fwType: 6, keys: 61, hallEffect: true },
  { productId: 0x0230, model: 'CK75', fwType: 6, keys: 81, hallEffect: true },
  { productId: 0x0232, model: 'CK75', fwType: 6, keys: 81, hallEffect: true },
  { productId: 0x0233, model: 'Flex 98', fwType: 1, keys: 98, hallEffect: false },
  { productId: 0x0234, model: 'FLEX 75 HE', fwType: 6, keys: 79, hallEffect: true },
  { productId: 0x0236, model: 'Yingren 75 HE', fwType: 6, keys: 79, hallEffect: true },
  { productId: 0x0237, model: 'EK87RT WP', fwType: 6, keys: 87, hallEffect: true },
  { productId: 0x0238, model: 'EK108 RT', fwType: 6, keys: 108, hallEffect: true },
  { productId: 0x0239, model: 'Lieguang 75', fwType: 6, keys: 80, hallEffect: true },
  { productId: 0x0241, model: 'CK87 MAX', fwType: 6, keys: 87, hallEffect: true },
  { productId: 0x0244, model: 'Bingren 75 HE', fwType: 6, keys: 81, hallEffect: true },
  { productId: 0x0246, model: 'Fengren 75 HE', fwType: 6, keys: 84, hallEffect: true },
  { productId: 0x0249, model: 'CK75', fwType: 6, keys: 81, hallEffect: true },
  { productId: 0x0252, model: 'CK108 HE', fwType: 6, keys: 108, hallEffect: true },
  { productId: 0x0253, model: 'CK87 MAX', fwType: 6, keys: 87, hallEffect: true },
  { productId: 0x0261, model: 'FLEX 75 HE', fwType: 6, keys: 79, hallEffect: true },
];

export function dareuTgModel(vendorId: number, productId: number): DareuTgModel | undefined {
  if (vendorId !== DAREU_VID) return undefined;
  return DAREU_TG_MODELS.find((m) => m.productId === productId);
}

export function reportIdForModel(model?: DareuTgModel): number {
  return model?.fwType === 1 ? HS_REPORT_ID : TG_REPORT_ID;
}
