import { describe, expect, it } from 'vitest';
import {
  Evidence,
  SafetyLevel,
  cableReason,
  configurable,
  emptyCapabilities,
  explainError,
  explainForLink,
  isTypingOnly,
  linkSummary,
  TimeoutError,
} from '@openkey/core';

const off = { simulated: false, experimentalEnabled: false };
const on = { simulated: false, experimentalEnabled: true };

function caps(evidence: Evidence | null) {
  const c = emptyCapabilities();
  if (evidence)
    c.rgb = configurable('device', true, evidence, { safety: SafetyLevel.SAFE_PERSISTENT });
  return c;
}

describe('what the connection allows', () => {
  it('a wired keyboard with verified writes has no limits', () => {
    expect(linkSummary(caps(Evidence.VERIFIED), 'usb', off).limits).toEqual([]);
  });

  it('a receiver with nothing writable is read-only, and says the cable is needed', () => {
    expect(linkSummary(caps(null), '2.4ghz', off).limits).toEqual(['wireless-read-only']);
  });

  it('a wireless link with some writes is partial', () => {
    expect(linkSummary(caps(Evidence.VERIFIED), 'bluetooth', off).limits).toEqual([
      'wireless-partial',
    ]);
  });

  it('a wired keyboard without any write path is read-only', () => {
    expect(linkSummary(caps(null), 'usb', off).limits).toEqual(['read-only']);
  });

  it('unverified writes wait for the experimental switch, and stop waiting once it is on', () => {
    expect(linkSummary(caps(Evidence.OBSERVED), 'usb', off)).toMatchObject({
      limits: ['experimental-only'],
      experimental: 1,
    });
    expect(linkSummary(caps(Evidence.OBSERVED), 'usb', on).limits).toEqual([]);
  });

  it('explains timeouts on a receiver or Bluetooth as a link problem, not a broken keyboard', () => {
    const x = explainError(new TimeoutError('No reply'));
    expect(explainForLink(x, 'usb')).toEqual(x);
    expect(explainForLink(x, '2.4ghz').hint).toMatch(/wake the keyboard/);
    expect(explainForLink(x, 'bluetooth').hint).toMatch(/USB cable/);
    const permission = explainError(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
    expect(explainForLink(permission, '2.4ghz')).toEqual(permission);
  });
});

describe('when the cable is the answer', () => {
  const page = (usagePage: number, features = 0) => ({
    collections: [{ usagePage, featureReports: Array.from({ length: features }) }],
  });

  it('keyboard and media-key pages alone carry typing only', () => {
    expect(isTypingOnly([page(0x01), page(0x0c)])).toBe(true);
  });

  it('a vendor page, a lighting page or a feature report is a possible settings channel', () => {
    expect(isTypingOnly([page(0x01), page(0xff60)])).toBe(false);
    expect(isTypingOnly([page(0x01), page(0xff00)])).toBe(false);
    expect(isTypingOnly([page(0x59)])).toBe(false);
    expect(isTypingOnly([page(0x01, 1)])).toBe(false);
  });

  it('a device that lists nothing (a serial keyboard) is not called typing only', () => {
    expect(isTypingOnly([])).toBe(false);
  });

  it('names the reason, and asks for no cable when a wired settings channel exists', () => {
    const typing = [page(0x01)];
    const vendor = [page(0xff60)];
    expect(cableReason({ transportHint: 'bluetooth', interfaces: vendor })).toBe('wireless');
    expect(cableReason({ transportHint: '2.4ghz', interfaces: typing })).toBe('wireless');
    expect(cableReason({ transportHint: 'usb', interfaces: typing })).toBe('typing-only');
    expect(cableReason({ transportHint: 'usb', interfaces: vendor })).toBeNull();
  });
});
