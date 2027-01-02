import { SONIX_BOARDS, endorfyBoard } from '@openkey/devices';
import { VIA_PROFILES } from '@openkey/devices/catalog';
import type { HidDeviceGroup } from '@openkey/hid';
import type * as ProtocolsModule from '@openkey/protocols';
import type { zmk } from '@openkey/protocols';
import type { DemoKind } from './demo-kinds.js';

/** A simulated keyboard, opened the same way as a real one. */
export type DemoDevice =
  | { group: HidDeviceGroup; consent?: string[] }
  | {
      channel: zmk.ByteChannel;
      usb: { vendorId: number; productId: number };
      onLocked?: () => void;
    };

type Protocols = typeof ProtocolsModule;

/** A board of the AJAZZ Windows-driver family, with the USB name it gives itself. */
const sonix =
  (id: string) =>
  (p: Protocols): DemoDevice => {
    const { vendorId, productId, names } = SONIX_BOARDS.find((b) => b.id === id)!;
    return {
      group: new p.sonixFeature.SonixFeatureSimulator({
        vendorId,
        productId,
        productName: names[0]!,
      }).device.group(),
    };
  };

const endorfy =
  (vendorId: number, productId: number) =>
  (p: Protocols): DemoDevice => ({
    group: new p.evision.EVisionV2Simulator(
      endorfyBoard(vendorId, productId)!.board,
    ).device.group(),
  });

/** `consent`: a simulator cannot be harmed, so its identification read needs no question. */
const DEMOS: Record<
  Exclude<DemoKind, `via:${string}`>,
  (p: Protocols) => DemoDevice | Promise<DemoDevice>
> = {
  ak820: (p) => ({ group: new p.sonixFeature.SonixFeatureSimulator().device.group() }),
  'ajazz-generic': (p) => ({
    group: new p.sonixFeature.SonixFeatureSimulator({
      vendorId: 0x0c45,
      productId: 0x8009,
      productName: 'USB KEYBOARD',
    }).device.group(),
    consent: ['sonix-feature'],
  }),
  'ak820-crs': (p) => ({
    group: new p.crs.CrsSimulator().device.group(),
    consent: [p.crs.crsProtocol.id],
  }),
  'ak980-v2-pro': (p) => ({
    group: new p.sonixAa55.SonixAa55Simulator(
      { vendorId: 0x0c45, productId: 0x8803, productName: 'AJAZZ AK980 V2 PRO' },
      { major: 1, minor: 9 },
      {
        frameVersion: 1,
        // Fn + F1 to F3: media keys, as an example of functions the keyboard has from the factory.
        factoryFn: [
          [1, [0x03, 0xea, 0x00, 0x00]],
          [2, [0x03, 0xe9, 0x00, 0x00]],
          [3, [0x03, 0xe2, 0x00, 0x00]],
        ],
      },
    ).device.group(),
  }),
  'ak820-max-he': (p) => ({
    group: new p.winbond.WinbondSimulator(p.winbond.NACODEX_IDENTITY).device.group(),
  }),
  ak650: (p) => ({
    group: new p.sonixFeature.SonixFeatureSimulator({
      vendorId: 0x05ac,
      productId: 0x024f,
      productName: 'AK650',
    }).device.group(),
  }),
  aks075: sonix('ajazz-aks075'),
  'aula-f75-max': sonix('aula-f75-max'),
  'aula-ea75-max': sonix('aula-ea75-max'),
  'epomaker-th99-iso': sonix('epomaker-th99-iso-de'),
  'epomaker-th108': sonix('epomaker-th108'),
  'epomaker-g84-pro': sonix('epomaker-g84-pro'),
  'feker-galaxy80': sonix('feker-galaxy80'),
  'mechlands-vibe99': sonix('mechlands-vibe99'),
  'ak680-max': (p) => ({
    group: new p.sonixAa55.SonixAa55Simulator(
      { vendorId: 0x0c45, productId: 0x80b4, productName: 'AJAZZ AK680 MAX' },
      { major: 1, minor: 9 },
      { hallEffect: true, rtPrecision: 1 },
    ).device.group(),
  }),
  'aula-f99-max': (p) => maker(p, 0x800a, 'AULA F99 MAX'),
  'aula-mini60-he-pro': (p) =>
    maker(p, 0x80b2, 'MINI 60 HE PRO', { hallEffect: true, rtPrecision: 1 }),
  'leobog-amg65': (p) => maker(p, 0x800a, 'LEOBOG AMG65'),
  'keyboardio-model-100': (p) => kaleidoscope(p, { vendorId: 0x3496, productId: 0x0006 }),
  'dygma-defy': (p) => kaleidoscope(p, { vendorId: 0x35ef, productId: 0x0010 }),
  via: (p) => ({ group: new p.via.ViaSimulator().device.group() }),
  vial: (p) => ({
    group: new p.via.ViaSimulator({
      identity: { vendorId: 0xfeed, productId: 0x6061, productName: 'OpenKey Vial demo 60%' },
      vial: {
        definition: p.via.VIAL_DEMO_DEFINITION,
        settings: { 7: [2, 200], 21: [4, 0], 3: [1, 0], 4: [2, 175], 2: [2, 50] },
        tapDance: 4,
        combos: 4,
        keyOverrides: 2,
      },
      encoders: 1,
      custom: p.via.VIAL_DEMO_CUSTOM(),
    }).device.group(),
  }),
  zmk: (p) => {
    // The demo keyboard starts locked and "presses" its unlock key a moment after OpenKey asks.
    const sim = new p.zmk.ZmkSimulator({ locked: true });
    return {
      channel: sim.channel(),
      usb: { vendorId: 0x1d50, productId: 0x615e },
      onLocked: () => setTimeout(() => sim.unlock(), 1200),
    };
  },
  hmk: (p) => ({ group: new p.hmk.HmkSimulator().device.group(), consent: ['hmk'] }),
  aj139: (p) => ({ group: new p.yjxMouse.YjxMouseSimulator().device.group() }),
  aj179: (p) => ({ group: new p.aj179Mouse.Aj179Simulator().device.group() }),
  razer: (p) => ({ group: new p.razer.RazerSimulator().device.group() }),
  rk61: (p) => ({ group: new p.rkClassic.RkClassicSimulator().device.group() }),
  mk870: (p) => ({ group: new p.winbond.WinbondSimulator().device.group() }),
  'aula-win60he': (p) => ({
    group: new p.winbond.WinbondSimulator({
      vendorId: 0x2e3c,
      productId: 0xc365,
      productName: 'AULA WIN60 HE',
    }).device.group(),
  }),
  cool68: (p) => ({ group: new p.byTechV3.ByTechV3Simulator().device.group() }),
  'dareu-cool60': (p) => ({ group: new p.dareuTg.DareuTgSimulator().device.group() }),
  'corsair-k100': (p) => ({ group: new p.corsair.CorsairBragiSimulator().device.group() }),
  'asus-azoth': (p) => ({ group: new p.asusRog.AsusRogSimulator().device.group() }),
  'aula-win60-se': (p) => ({ group: new p.photonLink.PhotonLinkSimulator().device.group() }),
  'gmmk-pro': (p) => ({
    group: new p.glorious.GloriousSimulator(
      p.glorious.gloriousModel(0x320f, 0x5044),
    ).device.group(),
  }),
  'gmmk2-65': (p) => ({
    group: new p.glorious.GloriousSimulator(
      p.glorious.gloriousModel(0x320f, 0x5045),
    ).device.group(),
  }),
  'gmmk2-96': (p) => ({
    group: new p.glorious.GloriousSimulator(
      p.glorious.gloriousModel(0x320f, 0x504b),
    ).device.group(),
  }),
  'gmmk-numpad': (p) => ({
    group: new p.glorious.GloriousSimulator(
      p.glorious.gloriousModel(0x320f, 0x5088),
    ).device.group(),
  }),
  'gmmk3-100': (p) => ({
    group: new p.glorious.GloriousSimulator(
      p.glorious.gloriousModel(0x342d, 0xe3c8),
    ).device.group(),
  }),
  'gmmk3-75': (p) => ({
    group: new p.glorious.GloriousSimulator(
      p.glorious.gloriousModel(0x342d, 0xe3c9),
    ).device.group(),
  }),
  'gmmk3-pro-65': (p) => ({
    group: new p.glorious.GloriousSimulator(
      p.glorious.gloriousModel(0x342d, 0xe3c7),
    ).device.group(),
  }),
  'gmmk3-pro-wireless-75': (p) => ({
    group: new p.glorious.GloriousSimulator(
      p.glorious.gloriousModel(0x342d, 0xe3cc),
    ).device.group(),
  }),
  'gmbk-75': (p) => ({
    group: new p.glorious.GloriousSimulator(
      p.glorious.gloriousModel(0x3794, 0xb000),
    ).device.group(),
  }),
  'gmmk-eternal-96': (p) => ({
    group: new p.glorious.GloriousSimulator(
      p.glorious.gloriousModel(0x3794, 0xb010),
    ).device.group(),
  }),
  'sdcx-hcy-k006': (p) => ({
    group: p.sdcxKeypad.SdcxKeypadSimulator.fresh(p.sdcxKeypad.HCY_K006).device.group(),
  }),
  'sdcx-k009': (p) => ({
    group: p.sdcxKeypad.SdcxKeypadSimulator.fresh(p.sdcxKeypad.K009).device.group(),
  }),
  'sdcx-sd014-k007': (p) => ({
    group: p.sdcxKeypad.SdcxKeypadSimulator.fresh(p.sdcxKeypad.SD014_K007).device.group(),
  }),
  'sdcx-sd-k4': (p) => ({
    group: p.sdcxKeypad.SdcxKeypadSimulator.fresh(p.sdcxKeypad.SD_K4).device.group(),
  }),
  'glra-k6-n1': (p) => ({
    group: p.sdcxKeypad.SdcxKeypadSimulator.fresh(p.sdcxKeypad.GLRA_K6_N1).device.group(),
  }),
  'bequiet-light-mount': (p) => ({ group: new p.beQuiet.BeQuietSimulator().device.group() }),
  'aula-hero68': (p) => ({
    group: new p.byTechV3.ByTechV3Simulator(p.byTechV3.HERO_68).device.group(),
  }),
  'lofree-flow-lite': (p) => ({
    group: new p.flowLite.FlowLiteSimulator().device.group(),
    consent: ['lofree-flow-lite'],
  }),
  'arbiter-polar-65': (p) => ({ group: new p.arbiter.ArbiterSimulator().device.group() }),
  'niz-atom66': (p) => ({ group: new p.niz.NizSimulator().device.group() }),
  'nzxt-function': (p) => ({ group: new p.nzxtFunction.NzxtFunctionSimulator().device.group() }),
  'anne-pro-2': (p) => ({ group: new p.annePro2.AnnePro2Simulator().device.group() }),
  'redragon-k552': (p) => ({
    group: new p.evision.EVisionSimulator({
      vendorId: 0x0c45,
      productId: 0x5104,
      productName: 'Redragon K552',
    }).device.group(),
  }),
  'ajazz-ak680-v3': (p) => ({ group: new p.xsyd.XsydSimulator().device.group() }),
  'chilkey-slice75': (p) => ({ group: new p.sparkLink.Slice75Simulator().device.group() }),
  'razer-huntsman-v3': (p) => ({
    group: new p.razer.RazerSimulator({
      vendorId: 0x1532,
      productId: 0x02a6,
      productName: 'Razer Huntsman V3 Pro',
    }).device.group(),
  }),
  'skyloong-gk61': (p) => ({ group: new p.gk6x.Gk6xSimulator().device.group() }),
  'skyloong-gk64': (p) => ({ group: new p.gk6x.Gk6xSimulator(p.gk6x.GK64).device.group() }),
  'zuoya-he30': (p) => ({
    group: new p.raven68.Raven68Simulator(p.raven68.HE30_MODELS[0]).device.group(),
  }),
  'mchose-jet75': (p) => ({
    group: new p.mchose.MchoseSimulator(
      p.mchose.glwBoards.find((b) => b.productId === 0x2118),
    ).device.group(),
  }),
  'kreo-hive-75': (p) => ({
    group: new p.evision.EVisionV2Simulator({
      vendorId: 0x320f,
      productId: 0x5055,
      model: 'Kreo Hive RGB',
    }).device.group(),
  }),
  'ajazz-ak992-rgb': (p) => ({
    group: new p.evision.EVisionV2Simulator({
      vendorId: 0x320f,
      productId: 0x50c2,
      model: 'USB Gaming Keyboard ',
    }).device.group(),
  }),
  'everglide-ae64': (p) => ({
    group: new p.wuque.WuqueSimulator(p.wuque.WUQUE_MODELS.find((m) => m.ae64)).device.group(),
  }),
  'steelseries-apex-pro-mini': (p) => ({
    group: new p.oemDirect.ApexMiniSimulator().device.group(),
  }),
  'redragon-k686-receiver': (p) => ({
    group: new p.aulaReceiver.K686Simulator().device.group(),
    consent: ['aula-receiver'],
  }),
  'gcome-raven68': (p) => ({ group: new p.raven68.Raven68Simulator().device.group() }),
  'hhkb-hybrid-jis': (p) => ({ group: new p.topre.TopreSimulator().device.group() }),
  'redragon-k617': (p) => ({
    group: new p.sinowealthPages.SinowealthPagesSimulator().device.group(),
    consent: ['sinowealth-pages'],
  }),
  'machenike-k500': (p) => ({
    group: new p.sinowealthPages.SinowealthPagesSimulator('stream').device.group(),
  }),
  'hhkb-studio': (p) => ({ group: new p.hhkbStudio.HhkbStudioSimulator().device.group() }),
  'mchose-ace68-air3': (p) => ({ group: new p.mchose.MchoseSimulator().device.group() }),
  'redragon-k721wrb': (p) => ({ group: new p.m484.M484Simulator().device.group() }),
  'drunkdeer-a75': (p) => ({ group: new p.drunkDeer.DrunkDeerSimulator().device.group() }),
  'drunkdeer-g65': (p) => ({
    group: new p.drunkDeerClassic.DrunkDeerClassicSimulator([11, 2, 1], 36, {
      vendorId: 0x352d,
      productId: 0x2384,
      productName: 'DrunkDeer G65',
    }).device.group(),
  }),
  'nuphy-air75-v3': (p) => ({ group: new p.nuPhyU1.NuPhyU1Simulator().device.group() }),
  'nuphy-air60he': (p) => ({
    group: new p.drunkDeer.DrunkDeerSimulator(
      { vendorId: 0x19f5, productId: 0xfee0, productName: 'NuPhy Air60 HE' },
      '115',
    ).device.group(),
  }),
  'monsgeek-fun60': (p) => royuanBoard(p, 2305, 0x502f),
  'attack-shark-x68he': (p) => royuanBoard(p, 2270, 0x502d),
  'akko-5075b-plus': (p) => royuanBoard(p, 1042, 0x4015),
  'epomaker-rt100': (p) => royuanBoard(p, 1379, 0x4015),
  'cherry-mx3s': (p) => ({ group: new p.cherry.CherrySimulator().device.group() }),
  'roccat-vulcan': (p) => ({ group: new p.roccatVulcan.RoccatVulcanSimulator().device.group() }),
  'fnatic-streak': (p) => ({ group: new p.fnaticStreak.FnaticStreakSimulator().device.group() }),
  'hyperx-origins-60': (p) => ({
    group: p.oemDirect.hyperxAlloyOrigins60Simulator().device.group(),
  }),
  'corsair-k55-xt': (p) => ({ group: p.oemDirect.corsairK55XtSimulator().device.group() }),
  'cougar-700k': (p) => ({ group: p.oemDirect.cougar700kSimulator().device.group() }),
  'steelseries-apex3': (p) => ({ group: p.oemDirect.steelseriesZonesSimulator().device.group() }),
  'msi-gk30': (p) => ({ group: p.oemDirect.msiGk30Simulator().device.group() }),
  'cooler-master-mk721': (p) => ({
    group: p.coolerMaster.createCoolerMasterV3Simulator().device.group(),
  }),
  'evga-z20': (p) => ({ group: p.oemDirect.evgaSimulator(0x260a).device.group() }),
  'lenovo-k500': (p) => ({ group: p.oemDirect.lenovoK500Simulator().device.group() }),
  'skyloong-gk104': (p) => ({ group: p.oemDirect.skyloongGk104Simulator().device.group() }),
  'red-square-keyrox': (p) => ({ group: p.oemDirect.createKeyroxSimulator().device.group() }),
  'gaizhonggai-68': (p) => ({ group: p.oemDirect.gaizhonggaiSimulator().device.group() }),
  'hyte-keeb-tkl': (p) => ({ group: p.oemDirect.hyteKeebTklSimulator().device.group() }),
  'endorfy-omnis': endorfy(0x3299, 0x0012),
  'endorfy-thock-75-wireless': sonix('endorfy-thock-75-wireless-it'),
  'endorfy-thock-v2': endorfy(0x3738, 0x00c4),
  'endorfy-celeris': endorfy(0x3738, 0x00ba),
  'cooler-master-mk750': (p) => ({
    group: new p.coolerMaster.CoolerMasterSimulator().device.group(),
  }),
  'mountain-everest': (p) => ({ group: new p.mountain.MountainEverestSimulator().device.group() }),
  'rk-c87he': (p) => ({ group: new p.sparkLink.SparkLinkSimulator().device.group() }),
  'mad68-he': (p) => ({ group: new p.madlions.MadlionsSimulator().device.group() }),
  gmk87: (p) => ({ group: new p.gmk87.Gmk87Simulator().device.group() }),
  'logitech-g810': (p) => ({ group: new p.logitechGled.LogitechGledSimulator().device.group() }),
  'alienware-aw410k': (p) => ({ group: new p.alienwareRgb.AlienwareSimulator().device.group() }),
  'aula-f99-bt': (p) => ({
    group: new p.aulaReceiver.AulaBluetoothSimulator().device.group(),
    consent: ['aula-receiver'],
  }),
  'aula-f87s': (p) => ({ group: new p.hubAa55.HubSimulator().device.group() }),
  lamparray: (p) => ({
    group: new p.lampArray.LampArraySimulator(p.lampArray.demoLamps()).device.group(),
  }),
  'aula-f75': aula('f75-fn59', [0x03, 0, 0, 0, 0, 0xcd]),
  'aula-f87-pro': aula('f87', [0x03, 0, 0, 0, 0x01, 0x0b]),
  'aula-f99-usb': aula('f99', [0x03, 0, 0, 0, 0, 0xa4]),
  'aula-f99-pro': aula('f99-pro', [0x03, 0, 0, 0, 0x01, 0x58]),
  'aula-f108': aula('f108', [0x03, 0, 0, 0, 0x01, 0xba]),
  'rk-r75': rkR75,
};

/** An AULA board on a BY Tech controller, with the factory keys of its own table. */
function aula(table: string, code: readonly number[]) {
  return async ({ byTech }: Protocols): Promise<DemoDevice> => {
    const [keys] = await byTech.aulaTables([table]);
    const f75 = table.startsWith('f75');
    const sim = new byTech.ByTechSimulator({
      modelCode: Uint8Array.from(code),
      page: f75 ? byTech.F75_PAGE : byTech.F99_PAGE,
      ...(keys ? { aula: keys } : {}),
    });
    // A real F75 also holds the two keys only its ISO version has.
    if (f75) sim.matrices.get(0)?.set([0, 0, 0, 0x32, 0, 0, 0, 0x64], 75 * 4);
    return { group: sim.device.group(), consent: ['by-tech'] };
  };
}

/** A board of the app AULA, Epomaker, LEOBOG and other makers ship. */
const maker = (
  p: Protocols,
  productId: number,
  productName: string,
  opts?: ConstructorParameters<Protocols['sonixAa55']['SonixAa55Simulator']>[2],
): DemoDevice => ({
  group: new p.sonixAa55.SonixAa55Simulator(
    { vendorId: 0x0c45, productId, productName },
    { major: 1, minor: 3 },
    opts,
  ).device.group(),
});

function kaleidoscope(p: Protocols, usb: { vendorId: number; productId: number }): DemoDevice {
  return { channel: p.kaleidoscope.KaleidoscopeSimulator.demo(usb).channel(), usb };
}

/** A board of ROYUAN's app, by the number it identifies itself with. */
async function royuanBoard(p: Protocols, id: number, productId: number): Promise<DemoDevice> {
  const board = (await p.royuan.loadRoyuanBoard(id))!;
  const sim = p.royuan.RoyuanSimulator.of(board, {
    vendorId: 0x3151,
    productId,
    productName: p.royuan.royuanName(board),
  });
  return { group: sim.device.group(), consent: ['royuan'] };
}

async function rkR75({ byTech }: Protocols): Promise<DemoDevice> {
  const sim = new byTech.ByTechSimulator({
    identity: {
      vendorId: 0x258a,
      productId: 0x015e,
      productName: 'Gaming Keyboard',
      manufacturer: 'BY Tech',
    },
    modelCode: byTech.R75_IDENTITY,
  });
  // The factory key layers from RK's own table; FN-layer keys RK does not list keep their
  // normal-layer key, as a plausible picture for the demo.
  const keys = await byTech.rkByTechKeys('015e');
  if (keys) {
    const base = new Array<number>(byTech.MATRIX_KEYS).fill(0);
    for (const [i, c] of byTech.rkFactory(keys, 0)) base[i] = c;
    sim.matrices.set(0, byTech.writeMatrix(base));
    for (const layer of [1, 2]) {
      const codes = base.slice();
      for (const [i, c] of byTech.rkFactory(keys, layer)) codes[i] = c;
      sim.matrices.set(layer, byTech.writeMatrix(codes));
    }
  }
  return { group: sim.device.group(), consent: ['by-tech'] };
}

/** Builds the simulated keyboard of a demo; undefined for an unknown VIA board. */
export async function demoDevice(kind: DemoKind): Promise<DemoDevice | undefined> {
  const p = await import('@openkey/protocols');
  if (!kind.startsWith('via:')) return DEMOS[kind as keyof typeof DEMOS](p);
  const profile = VIA_PROFILES.find((v) => v.id === kind.slice(4));
  return profile && { group: (await p.via.ViaSimulator.forProfile(profile)).device.group() };
}
