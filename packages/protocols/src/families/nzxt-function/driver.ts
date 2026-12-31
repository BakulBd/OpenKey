import { Evidence, ProtocolError } from '@openkey/core';
import type { PerKeyRgb, Rgb, RgbConfig } from '@openkey/core';
import { DirectEffect, DirectLightingDriver } from '../common/direct-lighting.js';
import { checkColor } from './codec.js';
import { NZXT_FUNCTION_PROTOCOL_ID, SOURCE } from './constants.js';
import { zoneLayout } from './models.js';
import type { FunctionModel } from './models.js';
import { NzxtFunctionSession } from './session.js';

type Args = ConstructorParameters<typeof DirectLightingDriver>;

export class NzxtFunctionDriver extends DirectLightingDriver {
  private readonly session: NzxtFunctionSession;

  constructor(group: Args[0], iface: Args[1], model: FunctionModel, opts: Args[3]) {
    const layout = zoneLayout(model);
    const leds = Array<string>(10).fill('');
    for (const key of layout.keys) if (key.light !== null) leds[key.light] = key.id;
    super(
      group,
      iface,
      {
        protocolId: NZXT_FUNCTION_PROTOCOL_ID,
        protocolName: 'NZXT Function',
        model: model.model,
        size: model.variant === 'full' ? 'full' : 'tkl',
        leds,
        layout,
        source: SOURCE,
        evidence: Evidence.INFERRED,
        canRelease: false,
        solidExtras: model.variant === 'full' ? [] : [4, 5],
      },
      opts,
    );
    this.session = new NzxtFunctionSession(() => this.tr(), model);
  }

  override getCapabilities() {
    const caps = super.getCapabilities();
    caps.rgb.acknowledged = caps.perKeyRgb.acknowledged = false;
    caps.perKeyRgb.value = `${this.spec.leds.filter(Boolean).length} zones`;
    caps.perKeyRgb.note = 'Each zone shares a colour. OpenKey shows the last colours sent.';
    return caps;
  }

  override getRgbEffects() {
    const catalog = super.getRgbEffects();
    for (const effect of catalog.effects)
      if (effect.id === DirectEffect.PER_KEY) effect.name = 'Zone colours';
    return catalog;
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    for (const [key, color] of Object.entries(colors)) {
      if (!this.spec.leds[Number(key)] || String(Number(key)) !== key)
        throw new ProtocolError('Unknown lighting zone.');
      checkColor(color);
    }
    await super.setPerKeyRgb(colors);
  }

  override async setRgbConfig(config: RgbConfig): Promise<void> {
    if (config.effect === DirectEffect.SOLID) {
      checkColor(config.color);
      if (!Number.isFinite(config.brightness)) throw new ProtocolError('Invalid brightness.');
    }
    await super.setRgbConfig(config);
  }

  protected async takeControl(): Promise<void> {
    await this.session.send('start');
  }

  protected async sendFrame(frame: Rgb[]): Promise<void> {
    await this.session.send('frame', frame);
  }
}
