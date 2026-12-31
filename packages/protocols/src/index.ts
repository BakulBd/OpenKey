import { ProtocolRegistry } from './registry.js';
import { sonixFeatureProtocol } from './families/sonix-feature/protocol.js';
import { sonixAa55Protocol } from './families/sonix-aa55/protocol.js';
import { qmkViaProtocol } from './families/minor/qmk-via.js';
import { sonixDongleProtocol } from './families/minor/sonix-dongle.js';
import { crsProtocol } from './families/minor/crs-aa55cc33.js';
import { byTechProtocol } from './families/by-tech/protocol.js';
import { byTechV3Protocol } from './families/by-tech-v3/protocol.js';
import { dareuTgProtocol } from './families/dareu-tg/protocol.js';
import { corsairBragiProtocol } from './families/corsair/bragi.js';
import { corsairCueProtocol } from './families/corsair/cue.js';
import { asusRogProtocol } from './families/asus-rog/protocol.js';
import { cherryProtocol } from './families/cherry/protocol.js';
import { roccatVulcanProtocol } from './families/roccat-vulcan/protocol.js';
import { fnaticStreakProtocol } from './families/fnatic-streak/protocol.js';
import { mountainEverestProtocol } from './families/mountain/protocol.js';
import { drunkDeerProtocol } from './families/drunkdeer/protocol.js';
import { drunkDeerClassicProtocol } from './families/drunkdeer-classic/protocol.js';
import { nuPhyU1Protocol } from './families/nuphy-u1/protocol.js';
import { photonLinkProtocol } from './families/photonlink/protocol.js';
import { gloriousProtocol } from './families/glorious/protocol.js';
import { sdcxKeypadProtocol } from './families/sdcx-keypad/protocol.js';
import { beQuietProtocol } from './families/bequiet/protocol.js';
import { lofreeFlowLiteProtocol } from './families/lofree-flow-lite/protocol.js';
import { arbiterProtocol } from './families/arbiter/protocol.js';
import { nizProtocol } from './families/niz/protocol.js';
import { nzxtFunctionProtocol } from './families/nzxt-function/protocol.js';
import { annePro2Protocol } from './families/annepro2/protocol.js';
import { gk6xProtocol } from './families/gk6x/protocol.js';
import { wuqueProtocol } from './families/wuque/protocol.js';
import { xsydProtocol } from './families/xsyd/protocol.js';
import { raven68Protocol } from './families/raven68/protocol.js';
import { topreProtocol } from './families/topre/protocol.js';
import { sinowealthPagesProtocol } from './families/sinowealth-pages/protocol.js';
import { hhkbStudioProtocol } from './families/hhkb-studio/protocol.js';
import { mchoseProtocol } from './families/mchose/protocol.js';
import { m484Protocol } from './families/m484/protocol.js';
import { royuanProtocol } from './families/royuan/protocol.js';
import { rkClassicProtocol } from './families/rk-classic/protocol.js';
import { sparkLinkProtocol } from './families/sparklink/protocol.js';
import { madlionsProtocol } from './families/madlions/protocol.js';
import { gmk87Protocol } from './families/gmk87/protocol.js';
import { logitechGledProtocol } from './families/logitech-gled/protocol.js';
import { alienwareProtocol } from './families/alienware-rgb/protocol.js';
import { aulaReceiverProtocol } from './families/aula-receiver/protocol.js';
import { rkM87ReceiverProtocol } from './families/aula-receiver/rk-m87.js';
import { hmkProtocol } from './families/hmk/protocol.js';
import { yjxMouseProtocol } from './families/yjx-mouse/protocol.js';
import { lampArrayProtocol } from './families/lamparray/protocol.js';
import { aj179MouseProtocol } from './families/aj179-mouse/protocol.js';
import { semicoProtocol } from './families/semico/protocol.js';
import { winbondProtocol } from './families/winbond/protocol.js';
import { hubProtocol } from './families/hub-aa55/protocol.js';
import { razerProtocol } from './families/razer/protocol.js';
import { wootingProtocol } from './families/wooting/protocol.js';
import { evisionProtocol } from './families/evision/protocol.js';
import { evisionV2Protocol } from './families/evision/v2.js';
import {
  bloodyB820RProtocol,
  duckyProtocol,
  hyperxOriginsProtocol,
} from './families/oem-direct/protocols.js';
import {
  hyperxAlloyElite2Protocol,
  hyperxAlloyFpsProtocol,
  hyperxAlloyOrigins60Protocol,
  hyperxAlloyOriginsCoreProtocol,
  hyperxOrigins265Protocol,
} from './families/oem-direct/hyperx.js';
import { hyteKeebTklProtocol } from './families/oem-direct/hyte-keeb.js';
import { xpgSummonerProtocol } from './families/oem-direct/xpg-summoner.js';
import { coolerMasterProtocol, coolerMasterV3Protocol } from './families/cooler-master/index.js';
import { steelSeriesProtocol } from './families/oem-direct/steelseries.js';
import {
  steelseriesApex3Protocol,
  steelseriesApex3TklProtocol,
  steelseriesApexOgProtocol,
  steelseriesM750Protocol,
} from './families/oem-direct/steelseries-zones.js';
import { hyperxEliteRgbProtocol } from './families/oem-direct/hyperx-elite-rgb.js';
import { msiGk30Protocol } from './families/oem-direct/msi-gk30.js';
import { corsairK55XtProtocol } from './families/oem-direct/corsair-k55-xt.js';
import { aocGk500Protocol } from './families/oem-direct/aoc-gk500.js';
import { cougar700kProtocol } from './families/oem-direct/cougar-700k.js';
import { dasKeyboardProtocol } from './families/oem-direct/das-keyboard.js';
import { redSquareKeyroxProtocol } from './families/oem-direct/red-square.js';
import { evgaProtocol } from './families/oem-direct/evga.js';
import { lenovoK500Protocol, lenovoK510Protocol } from './families/oem-direct/lenovo-legion.js';
import { skyloongGk104Protocol } from './families/oem-direct/skyloong-gk104.js';
import { asusSagarisProtocol } from './families/oem-direct/asus-sagaris.js';
import { gaizhonggaiProtocol } from './families/oem-direct/gaizhonggai.js';
import { logitechProtocol } from './families/logitech-hidpp/protocol.js';
import type { ProtocolDefinition } from './registry.js';
import { kaleidoscopeProtocol } from './families/kaleidoscope/protocol.js';
import { zmkStudioProtocol } from './families/zmk/protocol.js';
import { SIGNATURE_ADAPTERS } from './families/signatures.js';

export * from './registry.js';
export * from './session.js';
export * from './report.js';
export * from './fingerprint.js';
export * from './verdict.js';
export * from './diagnostics.js';
export * from './conformance.js';
export * from './ledger.js';
export { SIGNATURE_ADAPTERS } from './families/signatures.js';
export * as sonixFeature from './families/sonix-feature/index.js';
export * as sonixAa55 from './families/sonix-aa55/index.js';
export * as qmkVia from './families/minor/qmk-via.js';
export * as sonixDongle from './families/minor/sonix-dongle.js';
export * as crs from './families/minor/crs-aa55cc33.js';
export * as byTech from './families/by-tech/index.js';
export * as byTechV3 from './families/by-tech-v3/index.js';
export * as dareuTg from './families/dareu-tg/index.js';
export * as corsair from './families/corsair/index.js';
export * as asusRog from './families/asus-rog/index.js';
export * as cherry from './families/cherry/index.js';
export * as roccatVulcan from './families/roccat-vulcan/index.js';
export * as fnaticStreak from './families/fnatic-streak/index.js';
export * as mountain from './families/mountain/index.js';
export * as drunkDeer from './families/drunkdeer/index.js';
export * as drunkDeerClassic from './families/drunkdeer-classic/index.js';
export * as nuPhyU1 from './families/nuphy-u1/index.js';
export * as photonLink from './families/photonlink/index.js';
export * as glorious from './families/glorious/index.js';
export * as sdcxKeypad from './families/sdcx-keypad/index.js';
export * as beQuiet from './families/bequiet/index.js';
export * as flowLite from './families/lofree-flow-lite/index.js';
export * as arbiter from './families/arbiter/index.js';
export * as niz from './families/niz/index.js';
export * as nzxtFunction from './families/nzxt-function/index.js';
export * as annePro2 from './families/annepro2/index.js';
export * as gk6x from './families/gk6x/index.js';
export * as wuque from './families/wuque/index.js';
export * as xsyd from './families/xsyd/index.js';
export * as raven68 from './families/raven68/index.js';
export * as topre from './families/topre/index.js';
export * as sinowealthPages from './families/sinowealth-pages/index.js';
export * as hhkbStudio from './families/hhkb-studio/index.js';
export * as mchose from './families/mchose/index.js';
export * as m484 from './families/m484/index.js';
export * as via from './families/via/index.js';
export * as royuan from './families/royuan/index.js';
export * as rkClassic from './families/rk-classic/index.js';
export * as sparkLink from './families/sparklink/index.js';
export * as madlions from './families/madlions/index.js';
export * as gmk87 from './families/gmk87/index.js';
export * as logitechGled from './families/logitech-gled/index.js';
export * as alienwareRgb from './families/alienware-rgb/index.js';
export * as aulaReceiver from './families/aula-receiver/index.js';
export * as zmk from './families/zmk/index.js';
export * as kaleidoscope from './families/kaleidoscope/index.js';
export * as hmk from './families/hmk/index.js';
export * as yjxMouse from './families/yjx-mouse/index.js';
export * as lampArray from './families/lamparray/index.js';
export * as aj179Mouse from './families/aj179-mouse/index.js';
export * as semico from './families/semico/index.js';
export * as winbond from './families/winbond/index.js';
export * as hubAa55 from './families/hub-aa55/index.js';
export * as razer from './families/razer/index.js';
export * as wooting from './families/wooting/index.js';
export * as evision from './families/evision/index.js';
export * as oemDirect from './families/oem-direct/index.js';
export * as coolerMaster from './families/cooler-master/index.js';
export * as logitech from './families/logitech-hidpp/index.js';
export * from './families/common/direct-lighting.js';

/**
 * Families configured over USB serial (Web Serial). They never match a HID device, so they are not in
 * the HID registry; the app picks one from the serial port's USB identity.
 */
export const SERIAL_PROTOCOLS: readonly ProtocolDefinition[] = [
  zmkStudioProtocol,
  kaleidoscopeProtocol,
];

/** Registry with every HID protocol family OpenKey knows, plus descriptor-only signatures. */
export function createDefaultRegistry(): ProtocolRegistry {
  const r = new ProtocolRegistry()
    .register(sonixFeatureProtocol)
    .register(sonixAa55Protocol)
    .register(qmkViaProtocol)
    .register(sonixDongleProtocol)
    .register(crsProtocol)
    .register(byTechProtocol)
    .register(byTechV3Protocol)
    .register(dareuTgProtocol)
    .register(corsairCueProtocol)
    .register(corsairBragiProtocol)
    .register(asusRogProtocol)
    .register(cherryProtocol)
    .register(roccatVulcanProtocol)
    .register(fnaticStreakProtocol)
    .register(mountainEverestProtocol)
    .register(drunkDeerProtocol)
    .register(drunkDeerClassicProtocol)
    .register(photonLinkProtocol)
    .register(gloriousProtocol)
    .register(sdcxKeypadProtocol)
    .register(beQuietProtocol)
    .register(lofreeFlowLiteProtocol)
    .register(arbiterProtocol)
    .register(nizProtocol)
    .register(nzxtFunctionProtocol)
    .register(annePro2Protocol)
    .register(gk6xProtocol)
    .register(wuqueProtocol)
    .register(xsydProtocol)
    .register(raven68Protocol)
    .register(topreProtocol)
    .register(sinowealthPagesProtocol)
    .register(hhkbStudioProtocol)
    .register(mchoseProtocol)
    .register(m484Protocol)
    .register(nuPhyU1Protocol)
    .register(royuanProtocol)
    .register(rkClassicProtocol)
    .register(sparkLinkProtocol)
    .register(madlionsProtocol)
    .register(gmk87Protocol)
    .register(logitechGledProtocol)
    .register(alienwareProtocol)
    .register(aulaReceiverProtocol)
    .register(rkM87ReceiverProtocol)
    .register(hmkProtocol)
    .register(yjxMouseProtocol)
    .register(lampArrayProtocol)
    .register(aj179MouseProtocol)
    .register(semicoProtocol)
    .register(winbondProtocol)
    .register(hubProtocol)
    .register(razerProtocol)
    .register(wootingProtocol)
    .register(evisionProtocol)
    .register(evisionV2Protocol)
    .register(bloodyB820RProtocol)
    .register(hyperxOriginsProtocol)
    .register(hyperxAlloyElite2Protocol)
    .register(hyperxAlloyOrigins60Protocol)
    .register(hyperxAlloyOriginsCoreProtocol)
    .register(hyperxOrigins265Protocol)
    .register(hyperxAlloyFpsProtocol)
    .register(duckyProtocol)
    .register(xpgSummonerProtocol)
    .register(hyteKeebTklProtocol)
    .register(coolerMasterProtocol)
    .register(coolerMasterV3Protocol)
    .register(steelSeriesProtocol)
    .register(steelseriesApex3Protocol)
    .register(steelseriesApex3TklProtocol)
    .register(steelseriesApexOgProtocol)
    .register(steelseriesM750Protocol)
    .register(hyperxEliteRgbProtocol)
    .register(msiGk30Protocol)
    .register(corsairK55XtProtocol)
    .register(aocGk500Protocol)
    .register(cougar700kProtocol)
    .register(dasKeyboardProtocol)
    .register(redSquareKeyroxProtocol)
    .register(evgaProtocol)
    .register(lenovoK500Protocol)
    .register(lenovoK510Protocol)
    .register(skyloongGk104Protocol)
    .register(asusSagarisProtocol)
    .register(gaizhonggaiProtocol)
    .register(logitechProtocol);
  for (const p of SIGNATURE_ADAPTERS) r.plan(p);
  return r;
}
export * as example from './families/example/index.js';
