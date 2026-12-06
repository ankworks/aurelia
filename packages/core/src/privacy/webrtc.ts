/**
 * WebRTC IP-handling policy.
 *
 * Maps the `privacy.webrtcPolicy` preference onto Chromium's
 * `webrtc.ip_handling_policy` preference. Chromium implements the behaviour;
 * Aurelia only chooses the value.
 *
 *  - `default`                 - WebRTC may use every network interface;
 *  - `public-interfaces-only`  - WebRTC uses only the default route, so
 *                                private (LAN, VPN-internal) addresses are
 *                                not offered to sites;
 *  - `disable-non-proxied-udp` - WebRTC uses UDP only through a proxy and
 *                                otherwise falls back to TCP.
 *
 * An unknown stored value resolves to the schema default rather than to
 * Chromium's permissive `default`, so a corrupted preference cannot widen
 * what is exposed.
 *
 * This module is pure and is not yet wired into Chromium.
 */

export type WebRtcPolicy =
  'default' | 'public-interfaces-only' | 'disable-non-proxied-udp';

export const WEBRTC_POLICIES: readonly WebRtcPolicy[] = [
  'default',
  'public-interfaces-only',
  'disable-non-proxied-udp',
];

export const DEFAULT_WEBRTC_POLICY: WebRtcPolicy = 'public-interfaces-only';

/** Name of the Chromium preference that carries the policy. */
export const CHROMIUM_WEBRTC_IP_HANDLING_PREF = 'webrtc.ip_handling_policy';

export interface ResolvedWebRtcPolicy {
  policy: WebRtcPolicy;
  /** Value to write to {@link CHROMIUM_WEBRTC_IP_HANDLING_PREF}. */
  chromiumValue: string;
  /** Whether private interface addresses may be offered to sites. */
  mayUsePrivateInterfaces: boolean;
  /** Whether UDP may be used without going through a proxy. */
  allowsNonProxiedUdp: boolean;
}

const RESOLVED: Readonly<Record<WebRtcPolicy, ResolvedWebRtcPolicy>> = {
  default: {
    policy: 'default',
    chromiumValue: 'default',
    mayUsePrivateInterfaces: true,
    allowsNonProxiedUdp: true,
  },
  'public-interfaces-only': {
    policy: 'public-interfaces-only',
    chromiumValue: 'default_public_interface_only',
    mayUsePrivateInterfaces: false,
    allowsNonProxiedUdp: true,
  },
  'disable-non-proxied-udp': {
    policy: 'disable-non-proxied-udp',
    chromiumValue: 'disable_non_proxied_udp',
    mayUsePrivateInterfaces: false,
    allowsNonProxiedUdp: false,
  },
};

function isWebRtcPolicy(value: unknown): value is WebRtcPolicy {
  return (
    typeof value === 'string' &&
    (WEBRTC_POLICIES as readonly string[]).includes(value)
  );
}

/** Resolve a stored `privacy.webrtcPolicy` value. */
export function resolveWebRtcPolicy(stored?: unknown): ResolvedWebRtcPolicy {
  const policy = isWebRtcPolicy(stored) ? stored : DEFAULT_WEBRTC_POLICY;
  return { ...RESOLVED[policy] };
}
