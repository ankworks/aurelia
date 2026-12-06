import { describe, expect, it } from 'vitest';

import { getPrefDefinition } from '../prefs/schema.js';
import {
  DEFAULT_WEBRTC_POLICY,
  WEBRTC_POLICIES,
  resolveWebRtcPolicy,
} from './webrtc.js';

describe('resolveWebRtcPolicy', () => {
  it('matches the preference schema', () => {
    const pref = getPrefDefinition('privacy.webrtcPolicy');
    expect(pref?.type).toBe('enum');
    if (pref?.type !== 'enum') return;
    expect([...pref.values]).toEqual([...WEBRTC_POLICIES]);
    expect(pref.default).toBe(DEFAULT_WEBRTC_POLICY);
  });

  it.each([
    ['default', 'default', true, true],
    ['public-interfaces-only', 'default_public_interface_only', false, true],
    ['disable-non-proxied-udp', 'disable_non_proxied_udp', false, false],
  ] as const)('%s -> %s', (policy, chromiumValue, privateIfaces, udp) => {
    expect(resolveWebRtcPolicy(policy)).toEqual({
      policy,
      chromiumValue,
      mayUsePrivateInterfaces: privateIfaces,
      allowsNonProxiedUdp: udp,
    });
  });

  it('does not offer private interfaces in the default configuration', () => {
    expect(resolveWebRtcPolicy().mayUsePrivateInterfaces).toBe(false);
  });

  it.each([undefined, null, '', 'DEFAULT', 'allow-all', 7, true, {}])(
    'falls back to the restrictive default for %j',
    (stored) => {
      expect(resolveWebRtcPolicy(stored).policy).toBe(DEFAULT_WEBRTC_POLICY);
    },
  );

  it('returns a copy the caller cannot use to corrupt later results', () => {
    const first = resolveWebRtcPolicy('default');
    first.mayUsePrivateInterfaces = false;
    expect(resolveWebRtcPolicy('default').mayUsePrivateInterfaces).toBe(true);
  });
});
