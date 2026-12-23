/** Brand and model names for the boards of the ROYUAN app, which names a maker by the app it ships. */

/** The app's name for a maker → the brand people know. Names of factories and test apps are not here. */
const MAKERS: Record<string, string> = {
  akko: 'Akko',
  epomaker: 'Epomaker',
  monsgeek: 'MonsGeek',
  腹灵: 'FL Esports',
  keydous: 'Keydous',
  attackshark: 'Attack Shark',
  royalaxe: 'ROYALAXE',
  yunzii: 'YUNZII',
  eweadnv: 'EWEADN',
  eweadnx99: 'EWEADN',
  ajazz: 'AJAZZ',
  ajazzmouse: 'AJAZZ',
  hexgears: 'Hexgears',
  gamakay2: 'Gamakay',
  ousaid: 'DK (OUSAID)',
  kiiboom: 'KiiBOOM',
  noppoo: 'NOPPOO',
  morphus: 'MORPHUS',
  dustsilver: 'DUSTSILVER',
  magegee: 'MageGee',
  darmoshark: 'Darmoshark',
  vgn: 'VGN',
  ninja108: 'NINJA',
  ninja84prov2: 'NINJA',
  skyloong: 'Skyloong',
  sky: 'Skyloong',
  vkms: 'Valkyrie',
  luminkey: 'LUMINKEY',
  ikbc: 'iKBC',
  dukharo: 'Dukharo',
  firstblood: 'FirstBlood',
  meetion: 'MEETION',
  fantech: 'Fantech',
  piifoxdriver: 'PIIFOX',
  rampage: 'RAMPAGE',
  xiberia: 'XIBERIA',
  geanykey: 'GEANYKEY',
  dagk: 'DAGK',
  mechlands: 'Mechlands',
  mmd: 'MMD',
  amicis: 'AMICIS',
  alphalv: 'AlphaLv',
  boyi: 'BOYI',
  kovar: 'KOVAR',
  gemrise: 'GemRise',
  ausdom: 'AUSDOM',
  cox: 'COX',
  cox2: 'COX',
  coxca75: 'COX',
  darkalien: 'DARK ALIEN',
  domikey: 'Domikey',
  feker: 'FEKER',
  zenithprosoftware: 'ZENITH',
  inateckdesigner: 'Inateck',
  abko: 'ABKO',
  geekstarkeyboard: 'GeekStar',
  blacklyte: 'Blacklyte',
  nyfterug: 'Nyfter',
  durgod: 'DURGOD',
  irocks: 'i-Rocks',
  delux: 'DELUX',
  chilkey: 'Chilkey',
  kzzik87: 'Kzzi',
  machenikek600t: 'Machenike',
  rexus: 'REXUS',
  izxbc: 'IZXBC',
  magicforce: 'Magicforce',
  aoqelo: 'AOQELO',
  freewolf: 'FREEWOLF',
  mambasnake: 'MAMBASNAKE',
  titanhub: 'TITAN',
  acer: 'Acer',
  seendakgu: 'Seenda',
  atk: 'ATK',
  darkflash: 'darkFlash',
  onikumakeyboardg83: 'ONIKUMA',
  onikumakeyboardg30: 'ONIKUMA',
  vter: 'VTER',
  iqunix: 'IQUNIX',
  xenics: 'XENICS',
  红龙m94pro: 'Redragon',
  nyxi: 'NYXI',
  marvokeyboard: 'MARVO',
  minisforum: 'MINISFORUM',
  keychron: 'Keychron',
  womier: 'Womier',
  micropack: 'MICROPACK',
  mobifice: 'Mobifice',
  blitzwolfkb3: 'BlitzWolf',
  rakkfinetuner: 'RAKK',
  rakkhananultra: 'RAKK',
  sadeskatanask898: 'SADES',
  hansungcoltd: 'HANSUNG',
  jetwell: 'JETWELL',
  syntech: 'Syntech',
  angrymioo: 'AngryMiao',
  wizmax: 'WIZMAX',
  caluxluxury: 'WIZMAX',
  mynk: 'MYNK',
  qwertykey: 'QwertyKey',
  qwertykeyromania: 'QwertyKey',
  tietisynapse: 'TIETI',
  titangroup: 'TITAN',
  bow: 'B.O.W',
  xinmengk65keyboard: 'XINMENG',
  keysmeconsole: 'KeysMe',
  itouclub: 'ITOU',
  strayfe: 'strayfe',
  aplusexp: 'aplus',
  tsunami: 'TSUNAMI',
  keyceo: 'KEYCEO',
  雷神once81: 'ThundeRobot',
};

const key = (company: string) => company.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Brands a model name itself starts with, for apps that carry several makers' keyboards. */
const NAMED: [RegExp, string][] = [
  [/^AJAZZ\b|^AK(S|C)?\d{2,3}\b/i, 'AJAZZ'],
  [/^Akko\b/i, 'Akko'],
  [/^Epomaker\b/i, 'Epomaker'],
  [/^Inateck\b/i, 'Inateck'],
  [/^Mechlands\b/i, 'Mechlands'],
  [/^(Valkyrie|VK ?(\d\d|MAG))/i, 'Valkyrie'],
  [/^FEKER\b/i, 'FEKER'],
  [/^IQUNIX\b/i, 'IQUNIX'],
  [/^(Onikuma)\b/i, 'ONIKUMA'],
  [/^MonsGeek\b/i, 'MonsGeek'],
  [/^Gamakay\b/i, 'Gamakay'],
];

export function brandOf(company: string, model: string): string {
  const named = NAMED.find(([re]) => re.test(model))?.[1];
  const maker = MAKERS[key(company)];
  // An AK number is AJAZZ's own only where no other maker is known.
  return maker ?? named ?? '';
}

/** Spellings of a brand inside a model name, which would repeat it. */
const OWN: Record<string, RegExp> = {
  'Attack Shark': /^attack ?shark\s+/i,
  KiiBOOM: /^kiiboom\s+/i,
  Valkyrie: /^valkyrie\s+/i,
  'DK (OUSAID)': /^dk\s+/i,
};

/** The model name as people know it, without the brand in front. */
export function modelOf(name: string, brand: string): string {
  let t = name
    .replace(/（/g, ' (')
    .replace(/）/g, ')')
    .replace(/_/g, ' ')
    .replace(/\bLlte\b/, 'Lite') // the app’s own slip
    .replace(/\s+/g, ' ')
    .trim();
  const own =
    OWN[brand] ?? (brand ? new RegExp(`^${brand.replace(/[.()]/g, '\\$&')}\\s+`, 'i') : null);
  if (own) t = t.replace(own, '') || t;
  return t.replace(/ max$/, ' MAX').replace(/ pro$/, ' PRO');
}
