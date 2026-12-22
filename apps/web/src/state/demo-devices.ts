import { ansiKeys } from '@openkey/devices';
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
  'ak680-max': (p) => ({
    group: new p.sonixAa55.SonixAa55Simulator(
      { vendorId: 0x0c45, productId: 0x80b4, productName: 'AJAZZ AK680 MAX' },
      { major: 1, minor: 9 },
      { hallEffect: true, rtPrecision: 1 },
    ).device.group(),
  }),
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
  'drunkdeer-a75': (p) => ({ group: new p.drunkDeer.DrunkDeerSimulator().device.group() }),
  'nuphy-air60he': (p) => ({
    group: new p.drunkDeer.DrunkDeerSimulator(
      { vendorId: 0x19f5, productId: 0xfee0, productName: 'NuPhy Air60 HE' },
      0x01,
      0x00,
    ).device.group(),
  }),
  'monsgeek-fun60': (p) => {
    const board = new p.royuan.RoyuanSimulator(
      'gen2',
      2600,
      { vendorId: 0x3151, productId: 0x502f, productName: 'MonsGeek FUN60 PRO' },
      true,
    );
    // The driver learns the keys from the board, so the simulated one holds a real 60 % key map.
    board.base.fill(0);
    ansiKeys('60', 'win').forEach((k, slot) => board.base.set([0, 0, k.usage, 0], slot * 4));
    return { group: board.device.group(), consent: ['royuan'] };
  },
  'cherry-mx3s': (p) => ({ group: new p.cherry.CherrySimulator().device.group() }),
  'roccat-vulcan': (p) => ({ group: new p.roccatVulcan.RoccatVulcanSimulator().device.group() }),
  'fnatic-streak': (p) => ({ group: new p.fnaticStreak.FnaticStreakSimulator().device.group() }),
  'hyperx-origins-60': (p) => ({
    group: p.oemDirect.hyperxAlloyOrigins60Simulator().device.group(),
  }),
  'hyte-keeb-tkl': (p) => ({ group: p.oemDirect.hyteKeebTklSimulator().device.group() }),
  'endorfy-omnis': (p) => ({ group: new p.evision.EVisionV2Simulator().device.group() }),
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
  'aula-f75': (p) => ({
    group: new p.byTech.ByTechSimulator().device.group(),
    consent: ['by-tech'],
  }),
  'aula-f99-usb': (p) => ({
    group: new p.byTech.ByTechSimulator({
      modelCode: p.byTech.F99_IDENTITY,
      page: p.byTech.F99_PAGE,
      shortReplies: true,
    }).device.group(),
    consent: ['by-tech'],
  }),
  'rk-r75': rkR75,
};

function kaleidoscope(p: Protocols, usb: { vendorId: number; productId: number }): DemoDevice {
  return { channel: p.kaleidoscope.KaleidoscopeSimulator.demo(usb).channel(), usb };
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
