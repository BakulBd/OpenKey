/**
 * Brand and model names for the boards of the makers' app. The app has a page for each maker that
 * ships it, and USB product names that often start with the brand; nothing else names a maker.
 */

/** The app's page for a maker → the brand, where the page's boards leave no doubt. */
const PAGES: Record<string, string> = {
  aula: 'AULA',
  ajazz: 'AJAZZ',
  'a-jazz': 'AJAZZ',
  ajazz_: 'AJAZZ',
  epomaker: 'Epomaker',
  leobog: 'LEOBOG',
  leobog_rk: 'LEOBOG',
  womier: 'Womier',
  womier_en: 'Womier',
  womier_jx: 'Womier',
  vter: 'VTER',
  ganss: 'GANSS',
  eweadn: 'EWEADN',
  rk: 'Royal Kludge',
  latenpow: 'LATENPOW',
  langtu: 'LANGTU',
  qsenn: 'QSENN',
  cidoo: 'CIDOO',
  varo: 'VARO',
  iblancod: 'iBlancod',
  gattmoo: 'GATTMOO',
  xiberia: 'XIBERIA',
  mechlands: 'Mechlands',
  fortrek: 'Fortrek',
  zuohe: 'ZUOHE',
};

/** Brands named by the USB product name itself. */
const NAMED: [RegExp, string][] = [
  [/^AJAZZ\b|^AK(S?\d{2,3}|980)/i, 'AJAZZ'],
  [/^AULA\b/i, 'AULA'],
  [/^A[O0]C\b/i, 'AOC'],
  [/^EP[O0]MAKER\b/i, 'Epomaker'],
  [/^LEOBOG\b/i, 'LEOBOG'],
  [/^EWEADN\b/i, 'EWEADN'],
  [/^Womier\b/i, 'Womier'],
  [/^MCHOSE\b/i, 'MCHOSE'],
  [/^ATK\b/i, 'ATK'],
  [/^MSI\b/i, 'MSI'],
  [/^Fantech\b/i, 'Fantech'],
  [/^(Valkyrie|VK ?(75|99))/i, 'Valkyrie'],
  [/^(Langtu|LANGTU)\b/i, 'LANGTU'],
  [/^QSENN\b/i, 'QSENN'],
  [/^COX\b/i, 'COX'],
  [/^IROK\b/i, 'IROK'],
  [/^IYX\b/i, 'IYX'],
  [/^CIDOO\b/i, 'CIDOO'],
  [/^VARO\b/i, 'VARO'],
  [/^RK\d/i, 'Royal Kludge'],
  [/^Mechlands\b/i, 'Mechlands'],
  [/^FirstBlood\b/i, 'FirstBlood'],
  [/^ZORNHER\b/i, 'ZORNHER'],
  [/^(ORA )?Fortrek\b/i, 'Fortrek'],
  [/^IO Type/i, 'IO'],
  [/^Archon\b/i, 'Archon'],
  [/^Onikua\b/i, 'Onikua'],
];

/** Epomaker's receivers share one maker number with other brands, so numbers alone name nobody. */
export function brandOf(
  name: string,
  pages: ReadonlySet<string>,
  relays?: readonly [number, number],
): string {
  const named = NAMED.find(([re]) => re.test(name))?.[1];
  if (named) return named;
  const brands = [...new Set([...pages].map((p) => PAGES[p] ?? ''))];
  if (brands.length === 1 && brands[0]) return brands[0];
  // AJAZZ's own web driver gives its receivers maker number 1.
  return relays?.[0] === 1 && /^(2\.4g|hs usb) dongle/i.test(name) ? 'AJAZZ' : '';
}

/** The model as people know it: brand first, without the words that only describe the USB side. */
export function titleOf(name: string, brand = ''): string {
  let model = name
    .replace(/[-_ ]*(2\.4G|USB|Dongle|Wireless Receiver|Receiver)\b/gi, ' ')
    .replace(/^2\.4G /i, '')
    .replace(/(gaming ?)?keyboard\b/gi, ' ')
    .replace(/\bEP0MAKER\b/gi, 'Epomaker')
    .replace(/^A0C\b/, 'AOC')
    .replace(/^Nemwen\b/, 'NEWMEN')
    .replace(/_ANSI$/, '')
    .replace(/_/g, ' ')
    .replace(/^VK ?(75|99)/i, 'Valkyrie $1')
    .replace(/^Valkyrie-(99)pro/i, 'Valkyrie $1 Pro')
    .replace(/^(Valkyrie \d+)pro/i, '$1 Pro')
    .replace(/^Valkyrie-/i, 'Valkyrie ')
    .replace(/^F(108|87)ProV/i, 'F$1 Pro V')
    .replace(/^AULA F(108|87)ProV/i, 'AULA F$1 Pro V')
    .replace(/^AULA F108V/i, 'AULA F108 V')
    .replace(/^(AK\d+|AKS\d+)(MAX|PRO)$/i, '$1 $2')
    .replace(/^looting(\d+) pro/i, 'Looting$1 Pro')
    .replace(/(\d)(Pro|Ultra)\b/g, '$1 $2')
    .replace(/^([a-z]{1,2})(-?\d+)$/, (m) => m.toUpperCase())
    .replace(/\s+/g, ' ')
    .replace(/[-\s]+$/, '')
    .trim();
  if (!model) return '';
  // "AULA AULA F65" and "Epomaker TH108" alike become one brand and the model.
  if (brand && model.toLowerCase().startsWith(brand.toLowerCase()))
    model = model.slice(brand.length).replace(/^[-\s]+/, '');
  else if (brand && model.includes(brand)) return model;
  if (brand === 'IO') model = model.replace(/^Type68/, 'Type 68');
  return [brand, model.charAt(0).toUpperCase() + model.slice(1)].filter(Boolean).join(' ');
}
