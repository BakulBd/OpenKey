/**
 * Every adapter in the default registry against the conformance kit (packages/protocols/src/
 * conformance.ts). A new adapter gets these checks by adding a sample device below.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseSupportBundle } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import type { HidDeviceGroup } from '@openkey/hid';
import {
  ProtocolRegistry,
  crs,
  checkManifest,
  checkMatchPurity,
  checkProbeTraffic,
  createDefaultRegistry,
  offlineGroup,
  sonixAa55,
  sonixFeature,
  byTech,
  byTechV3,
  dareuTg,
  corsair,
  asusRog,
  cherry,
  roccatVulcan,
  fnaticStreak,
  mountain,
  sparkLink,
  drunkDeer,
  drunkDeerClassic,
  nuPhyU1,
  photonLink,
  glorious,
  sdcxKeypad,
  beQuiet,
  flowLite,
  arbiter,
  niz,
  nzxtFunction,
  annePro2,
  gk6x,
  wuque,
  xsyd,
  raven68,
  topre,
  sinowealthPages,
  hhkbStudio,
  mchose,
  m484,
  royuan,
  aulaReceiver,
  hmk,
  yjxMouse,
  lampArray,
  aj179Mouse,
  semico,
  winbond,
  hubAa55,
  razer,
  wooting,
  evision,
  coolerMaster,
  oemDirect,
  logitech,
  madlions,
  gmk87,
  logitechGled,
  alienwareRgb,
} from '@openkey/protocols';
import { ROOT } from '../helpers.js';

const rawHid = (page: number, usage: number, size: number) => ({
  usagePage: page,
  usage,
  inputReports: [{ reportId: 0, size }],
  outputReports: [{ reportId: 0, size }],
  featureReports: [],
});

/** A device each adapter is expected to identify, answering exactly like the documented firmware. */
const SAMPLES: Record<string, () => MockHidDevice> = {
  'sonix-feature': () => new sonixFeature.SonixFeatureSimulator().device,
  'by-tech': () => new byTech.ByTechSimulator().device,
  'by-tech-v3': () => new byTechV3.ByTechV3Simulator().device,
  'dareu-tg': () => new dareuTg.DareuTgSimulator().device,
  'corsair-cue': () => new corsair.CorsairCueSimulator().device,
  'corsair-bragi': () => new corsair.CorsairBragiSimulator().device,
  'asus-rog': () => new asusRog.AsusRogSimulator().device,
  'cherry-rgb': () => new cherry.CherrySimulator().device,
  'roccat-vulcan': () => new roccatVulcan.RoccatVulcanSimulator().device,
  'fnatic-streak': () => new fnaticStreak.FnaticStreakSimulator().device,
  'mountain-everest': () => new mountain.MountainEverestSimulator().device,
  sparklink: () => new sparkLink.SparkLinkSimulator().device,
  drunkdeer: () => new drunkDeer.DrunkDeerSimulator().device,
  'drunkdeer-classic': () => new drunkDeerClassic.DrunkDeerClassicSimulator().device,
  'nuphy-u1': () => new nuPhyU1.NuPhyU1Simulator().device,
  photonlink: () => new photonLink.PhotonLinkSimulator().device,
  glorious: () => new glorious.GloriousSimulator().device,
  'sdcx-keypad': () => new sdcxKeypad.SdcxKeypadSimulator().device,
  bequiet: () => new beQuiet.BeQuietSimulator().device,
  'lofree-flow-lite': () => new flowLite.FlowLiteSimulator().device,
  arbiter: () => new arbiter.ArbiterSimulator().device,
  niz: () => new niz.NizSimulator().device,
  'nzxt-function': () => new nzxtFunction.NzxtFunctionSimulator().device,
  annepro2: () => new annePro2.AnnePro2Simulator().device,
  gk6x: () => new gk6x.Gk6xSimulator().device,
  wuque: () => new wuque.WuqueSimulator().device,
  xsyd: () => new xsyd.XsydSimulator().device,
  raven68: () => new raven68.Raven68Simulator().device,
  topre: () => new topre.TopreSimulator().device,
  'sinowealth-pages': () => new sinowealthPages.SinowealthPagesSimulator().device,
  'hhkb-studio': () => new hhkbStudio.HhkbStudioSimulator().device,
  mchose: () => new mchose.MchoseSimulator().device,
  m484: () => new m484.M484Simulator().device,
  royuan: () => new royuan.RoyuanSimulator().device,
  'aula-receiver': () => new aulaReceiver.AulaReceiverSimulator().device,
  'rk-m87-receiver': () => new aulaReceiver.RkM87ReceiverSimulator().device,
  hmk: () => new hmk.HmkSimulator().device,
  'yjx-mouse': () => new yjxMouse.YjxMouseSimulator().device,
  'hid-lamparray': () => new lampArray.LampArraySimulator().device,
  'aj179-mouse': () => new aj179Mouse.Aj179Simulator().device,
  'semico-lighting': () => new semico.SemicoSimulator().device,
  'winbond-lighting': () => new winbond.WinbondSimulator().device,
  'hub-aa55': () => new hubAa55.HubSimulator().device,
  'razer-chroma': () => new razer.RazerSimulator().device,
  'wooting-rgb': () => new wooting.WootingSimulator().device,
  evision: () => new evision.EVisionSimulator().device,
  'evision-v2': () => new evision.EVisionV2Simulator().device,
  'bloody-b820r': () => oemDirect.bloodyB820RSimulator().device,
  'hyperx-alloy-origins': () => oemDirect.hyperxOriginsSimulator().device,
  'hyperx-alloy-elite-2': () => oemDirect.hyperxAlloyElite2Simulator().device,
  'hyperx-alloy-origins-60': () => oemDirect.hyperxAlloyOrigins60Simulator().device,
  'hyperx-origins-2-65': () => oemDirect.hyperxOrigins265Simulator().device,
  'hyperx-alloy-fps': () => oemDirect.hyperxAlloyFpsSimulator().device,
  'hyperx-alloy-origins-core': () => oemDirect.hyperxAlloyOriginsCoreSimulator().device,
  'xpg-summoner': () => oemDirect.xpgSummonerSimulator().device,
  'hyte-keeb-tkl': () => oemDirect.hyteKeebTklSimulator().device,
  'cooler-master': () => new coolerMaster.CoolerMasterSimulator().device,
  'cooler-master-v3': () => coolerMaster.createCoolerMasterV3Simulator().device,
  'ducky-rgb': () => oemDirect.duckySimulator().device,
  'steelseries-apex': () => new oemDirect.SteelSeriesSimulator().device,
  'steelseries-apex3': () => oemDirect.steelseriesZonesSimulator().device,
  'steelseries-apex3-tkl': () => oemDirect.steelseriesZonesSimulator(0x1622).device,
  'steelseries-apex-og': () => oemDirect.steelseriesZonesSimulator(0x1202).device,
  'steelseries-m750': () => oemDirect.steelseriesZonesSimulator(0x0616).device,
  'hyperx-elite-rgb': () => oemDirect.hyperxEliteRgbSimulator().device,
  'msi-gk30': () => oemDirect.msiGk30Simulator().device,
  'corsair-k55-xt': () => oemDirect.corsairK55XtSimulator().device,
  'aoc-gk500': () => oemDirect.aocGk500Simulator().device,
  'cougar-700k': () => oemDirect.cougar700kSimulator().device,
  'das-keyboard-rgb': () => oemDirect.createDasKeyboardSimulator().device,
  'red-square-keyrox': () => oemDirect.createKeyroxSimulator().device,
  'evga-z': () => oemDirect.evgaSimulator().device,
  'lenovo-k500': () => oemDirect.lenovoK500Simulator().device,
  'lenovo-k510': () => oemDirect.lenovoK510Simulator().device,
  'skyloong-gk104': () => oemDirect.skyloongGk104Simulator().device,
  'asus-sagaris': () => oemDirect.asusSagarisSimulator().device,
  gaizhonggai: () => oemDirect.gaizhonggaiSimulator().device,
  'logitech-hidpp': () => new logitech.LogitechSimulator().device,
  madlions: () => new madlions.MadlionsSimulator().device,
  gmk87: () => new gmk87.Gmk87Simulator().device,
  'logitech-gled': () => new logitechGled.LogitechGledSimulator().device,
  'alienware-rgb': () => new alienwareRgb.AlienwareSimulator().device,
  'rk-classic': () =>
    new MockHidDevice({ vendorId: 0x258a, productId: 0x004a, productName: 'RK61RGB Wired' }, [
      {
        info: {
          collections: [
            {
              usagePage: 0x0001,
              usage: 0x0080,
              inputReports: [],
              outputReports: [],
              featureReports: [{ reportId: 0x0a, size: 64 }],
            },
          ],
        },
        behavior: { onFeatureSet: () => undefined },
      },
    ]),
  'sonix-aa55': () => new sonixAa55.SonixAa55Simulator().device,
  'qmk-via': () =>
    new MockHidDevice({ vendorId: 0xfeed, productId: 0x0001, productName: 'QMK board' }, [
      {
        info: { collections: [rawHid(0xff60, 0x61, 32)] },
        behavior: {
          onOutput: (_id, d, ctx) => {
            const r = new Uint8Array(32);
            r.set([d[0]!, 0x00, 0x0c]);
            ctx.emitInput(r);
          },
        },
      },
    ]),
  'sonix-dongle': () =>
    new MockHidDevice(
      { vendorId: 0x0c45, productId: 0xfdfd, productName: '2.4G Dongle' },
      [
        {
          info: { collections: [rawHid(0xff60, 0x61, 32)] },
          behavior: {
            onOutput: (_id, d, ctx) => {
              const r = new Uint8Array(32);
              r.set([d[0]!, d[1]!, 0x01, 87]);
              ctx.emitInput(r);
            },
          },
        },
      ],
      '2.4ghz',
    ),
  'crs-aa55cc33': () => new crs.CrsSimulator().device,
};

/** Descriptor sets every matcher must handle purely: all diagnostic fixtures and all samples. */
function corpus(): HidDeviceGroup[] {
  const dir = path.join(ROOT, 'fixtures/diagnostics');
  const fixtures = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => offlineGroup(parseSupportBundle(readFileSync(path.join(dir, f), 'utf8')).device!));
  return [...fixtures, ...Object.values(SAMPLES).map((s) => s().group())];
}

const registry = createDefaultRegistry();

describe('adapter conformance', () => {
  it('every adapter has a sample device', () => {
    expect(Object.keys(SAMPLES).sort()).toEqual(
      registry
        .list()
        .map((p) => p.id)
        .sort(),
    );
  });

  for (const def of [...registry.list(), ...registry.planned()]) {
    it(`${def.id}: manifest and probe plan`, () => {
      expect(checkManifest(def)).toEqual([]);
    });
  }

  for (const def of registry.list()) {
    it(`${def.id}: match() is pure on every known descriptor set`, () => {
      for (const g of corpus()) expect(checkMatchPurity(def, g)).toEqual([]);
    });

    it(`${def.id}: identifies its sample and sends only declared operations`, async () => {
      const dev = SAMPLES[def.id]!();
      const solo = new ProtocolRegistry().register(def);
      const report = await solo.detect(dev.group(), { level: 'handshake', consent: [def.id] });
      expect(checkProbeTraffic(def, dev.traffic, 'handshake')).toEqual([]);
      const handshake = def.probePlan.operations.some((o) => o.level === 'handshake');
      // Write-only protocols identified from the vendor's model list send nothing and still identify.
      const listed = def.probePlan.identifiedBy === 'vendor-model-list';
      expect(report.candidates[0]!.probe?.identified ?? false).toBe(handshake || listed);
      if (listed) expect(dev.traffic).toEqual([]);
    });

    it(`${def.id}: the passive level sends nothing`, async () => {
      const dev = SAMPLES[def.id]!();
      await new ProtocolRegistry().register(def).detect(dev.group(), { level: 'passive' });
      expect(dev.traffic.filter((t) => t.op !== 'feature-get')).toEqual([]);
      expect(checkProbeTraffic(def, dev.traffic, 'passive')).toEqual([]);
    });

    it(`${def.id}: never auto-probes an unrelated identity`, () => {
      // Public-specification reads on collections reserved for them (VIA raw HID, HID LampArray).
      if (def.id === 'qmk-via' || def.id === 'hid-lamparray') return;
      const foreign = {
        ...SAMPLES[def.id]!().group(),
        identity: { vendorId: 0x1234, productId: 0x5678, productName: 'Unrelated' },
      };
      expect(def.probePlan.autoConsent(foreign).auto).toBe(false);
    });
  }

  it('flags undeclared probe packets (the check is not vacuous)', () => {
    const def = registry.get('sonix-feature')!;
    const save = new Uint8Array(64);
    save.set([0x04, 0x02]);
    const start = new Uint8Array(64);
    start.set([0x04, 0x18]);
    expect(
      checkProbeTraffic(def, [{ op: 'feature-set', reportId: 0, data: save }], 'handshake'),
    ).toHaveLength(1);
    expect(
      checkProbeTraffic(def, [{ op: 'feature-set', reportId: 0, data: start }], 'passive'),
    ).toHaveLength(1);
    expect(
      checkProbeTraffic(def, [{ op: 'feature-set', reportId: 0, data: start }], 'handshake'),
    ).toEqual([]);
  });

  it('the registry refuses adapters written against another contract version', () => {
    const def = registry.get('qmk-via')!;
    expect(() => new ProtocolRegistry().register({ ...def, apiVersion: 99 })).toThrow(
      /contract v99/,
    );
    expect(() => new ProtocolRegistry().register({ ...def, id: 'Bad_Id' })).toThrow(/kebab-case/);
  });
});
