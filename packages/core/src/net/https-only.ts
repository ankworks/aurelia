/**
 * HTTPS-only navigation policy.
 *
 * Decides, for a top-level navigation, whether an `http://` URL is upgraded to
 * `https://`, and what happens when the upgraded request fails. The policy is
 * driven by the `privacy.httpsOnlyMode` preference:
 *
 *  - `off`      - navigations are left alone;
 *  - `balanced` - public hosts are upgraded; if HTTPS fails the user sees an
 *                 interstitial and may continue over HTTP for that host;
 *  - `strict`   - every non-loopback host is upgraded; if HTTPS fails the
 *                 navigation is blocked and there is no continue button.
 *
 * Two rules hold in every mode:
 *
 *  1. There is no silent downgrade. A failed upgrade never yields "load the
 *     HTTP URL" as a decision; it yields an interstitial or a block.
 *  2. HTTP is only ever reached through an explicit exception: a host the user
 *     added to the exception list, or (in `balanced`) the interstitial's
 *     continue action, which the caller records as a session exception.
 *
 * Loopback hosts are never upgraded: they do not leave the machine, and local
 * development servers rarely have certificates. Other non-public hosts
 * (private address ranges, single-label names, `.local`, ...) usually cannot
 * obtain a publicly trusted certificate, so `balanced` leaves them alone and
 * `strict` upgrades them like any other host.
 *
 * This module is pure. It describes the decision the Aurelia navigation
 * throttle must make; it does not perform navigations and is not yet wired
 * into Chromium.
 */

export type HttpsOnlyMode = 'off' | 'balanced' | 'strict';

export const HTTPS_ONLY_MODES: readonly HttpsOnlyMode[] = [
  'off',
  'balanced',
  'strict',
];

/** Where a hostname points, as far as it can be told without resolving it. */
export type HostLocality = 'loopback' | 'private' | 'public';

/**
 * Special-use suffixes that never name a public host.
 * `.localhost` (RFC 6761) is handled separately as loopback.
 */
export const NON_PUBLIC_SUFFIXES: readonly string[] = [
  'local', // RFC 6762 (mDNS)
  'home.arpa', // RFC 8375
  'internal', // reserved for private use by ICANN
  'test', // RFC 6761
];

function parseIpv4(host: string): number[] | null {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const value = Number(part);
    if (value > 255) return null;
    octets.push(value);
  }
  return octets;
}

function classifyIpv4(octets: readonly number[]): HostLocality {
  const [a = 0, b = 0] = octets;
  if (a === 127) return 'loopback';
  if (a === 10) return 'private';
  if (a === 172 && b >= 16 && b <= 31) return 'private';
  if (a === 192 && b === 168) return 'private';
  if (a === 169 && b === 254) return 'private'; // link-local
  if (a === 100 && b >= 64 && b <= 127) return 'private'; // CGNAT, RFC 6598
  if (a === 0) return 'private'; // "this network"
  return 'public';
}

/** Expand a (URL-normalised) IPv6 literal into eight 16-bit groups. */
function parseIpv6(literal: string): number[] | null {
  const halves = literal.split('::');
  if (halves.length > 2) return null;
  const toGroups = (text: string): number[] | null => {
    if (text === '') return [];
    const groups: number[] = [];
    for (const part of text.split(':')) {
      if (!/^[0-9a-f]{1,4}$/i.test(part)) return null;
      groups.push(Number.parseInt(part, 16));
    }
    return groups;
  };
  const head = toGroups(halves[0] ?? '');
  const tail = halves.length === 2 ? toGroups(halves[1] ?? '') : [];
  if (head === null || tail === null) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const missing = 8 - head.length - tail.length;
  if (missing < 1) return null;
  return [...head, ...new Array<number>(missing).fill(0), ...tail];
}

function classifyIpv6(groups: readonly number[]): HostLocality {
  const first = groups[0] ?? 0;
  const leadingZero = groups.slice(0, 5).every((group) => group === 0);
  // ::ffff:a.b.c.d (IPv4-mapped): classify the embedded IPv4 address.
  if (leadingZero && groups[5] === 0xffff) {
    const high = groups[6] ?? 0;
    const low = groups[7] ?? 0;
    return classifyIpv4([high >> 8, high & 0xff, low >> 8, low & 0xff]);
  }
  if (groups.slice(0, 7).every((group) => group === 0)) {
    // ::1 is loopback; :: is the unspecified address.
    return groups[7] === 1 ? 'loopback' : 'private';
  }
  if ((first & 0xfe00) === 0xfc00) return 'private'; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return 'private'; // fe80::/10 link-local
  return 'public';
}

/**
 * Classify a hostname as it appears in `URL.hostname` (lower-case, IPv4
 * literals in dotted-quad form, IPv6 literals in brackets).
 *
 * The classification is syntactic. A public-looking name that resolves to a
 * private address is still `public` here, which errs on the side of upgrading.
 */
export function classifyHostLocality(hostname: string): HostLocality {
  let host = hostname.toLowerCase();
  if (host.endsWith('.')) host = host.slice(0, -1);
  if (host === '') return 'private';

  if (host.startsWith('[') && host.endsWith(']')) {
    const groups = parseIpv6(host.slice(1, -1));
    return groups === null ? 'public' : classifyIpv6(groups);
  }

  const ipv4 = parseIpv4(host);
  if (ipv4 !== null) return classifyIpv4(ipv4);

  if (host === 'localhost' || host.endsWith('.localhost')) return 'loopback';
  if (!host.includes('.')) return 'private'; // single-label intranet name
  if (
    NON_PUBLIC_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`),
    )
  ) {
    return 'private';
  }
  return 'public';
}

export interface HttpsUpgradeOptions {
  /** Value of `privacy.httpsOnlyMode`. Defaults to `balanced`. */
  mode?: HttpsOnlyMode;
  /**
   * Hosts the user explicitly allowed over HTTP (persistent exceptions plus
   * this session's interstitial choices). Matching is exact on the hostname:
   * an exception for `example.com` does not cover `www.example.com`.
   */
  exceptionHosts?: readonly string[];
}

export type HttpsUpgradeReason =
  /** `privacy.httpsOnlyMode` is `off`. */
  | 'mode-off'
  /** Not an absolute `http://` URL (already HTTPS, another scheme, unparseable). */
  | 'not-http'
  /** Loopback host; never upgraded. */
  | 'loopback'
  /** Non-public host, left alone in `balanced`. */
  | 'private-host'
  /** The user allowed HTTP for this host. */
  | 'user-exception'
  /** The navigation is upgraded. */
  | 'upgraded';

export interface HttpsUpgradeDecision {
  action: 'none' | 'upgrade';
  /** URL to navigate to: the `https://` URL when upgrading, else the input. */
  url: string;
  reason: HttpsUpgradeReason;
}

function normaliseHost(host: string): string {
  const lowered = host.trim().toLowerCase();
  return lowered.endsWith('.') ? lowered.slice(0, -1) : lowered;
}

/**
 * Decide whether a top-level navigation is upgraded to HTTPS.
 *
 * The path, query, fragment and any explicit port are preserved; only the
 * scheme changes. An explicit non-default port is kept because the policy
 * cannot know which port serves HTTPS; if nothing answers there, the failure
 * is handled by {@link decideHttpsFallback}.
 */
export function decideHttpsUpgrade(
  url: string,
  options: HttpsUpgradeOptions = {},
): HttpsUpgradeDecision {
  const mode = options.mode ?? 'balanced';
  const none = (reason: HttpsUpgradeReason): HttpsUpgradeDecision => ({
    action: 'none',
    url,
    reason,
  });

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return none('not-http');
  }
  if (parsed.protocol !== 'http:') return none('not-http');
  if (mode === 'off') return none('mode-off');

  const locality = classifyHostLocality(parsed.hostname);
  if (locality === 'loopback') return none('loopback');

  const host = normaliseHost(parsed.hostname);
  const exceptions = options.exceptionHosts ?? [];
  if (exceptions.some((exception) => normaliseHost(exception) === host)) {
    return none('user-exception');
  }

  if (locality === 'private' && mode === 'balanced') {
    return none('private-host');
  }

  parsed.protocol = 'https:';
  return { action: 'upgrade', url: parsed.href, reason: 'upgraded' };
}

/** Why the upgraded HTTPS request did not produce a page. */
export type HttpsUpgradeFailure =
  'connection-failed' | 'timeout' | 'certificate-error';

export interface HttpsFallbackDecision {
  /**
   * `interstitial` - show the warning page; `block` - show an error page.
   * Loading the HTTP URL without asking is deliberately not representable.
   */
  action: 'interstitial' | 'block';
  /** Whether the page offers "continue to the HTTP site". */
  canProceed: boolean;
  /**
   * Host to add to the session exception list if the user continues.
   * `null` when continuing is not offered.
   */
  sessionExceptionHost: string | null;
  failure: HttpsUpgradeFailure;
}

/**
 * Decide what happens after an upgraded navigation failed.
 *
 * `originalUrl` is the `http://` URL the user asked for. In `balanced` the
 * user may continue; the caller then adds `sessionExceptionHost` to the
 * exception list and retries, so {@link decideHttpsUpgrade} returns
 * `user-exception` instead of looping. In `strict` the navigation is blocked;
 * the only way to HTTP is a persistent exception added in settings.
 */
export function decideHttpsFallback(
  originalUrl: string,
  failure: HttpsUpgradeFailure,
  mode: HttpsOnlyMode = 'balanced',
): HttpsFallbackDecision {
  const block: HttpsFallbackDecision = {
    action: 'block',
    canProceed: false,
    sessionExceptionHost: null,
    failure,
  };
  // `off` never upgrades, so there is nothing to fall back from. Failing
  // closed keeps a caller bug from turning into a silent downgrade.
  if (mode !== 'balanced') return block;

  let parsed: URL;
  try {
    parsed = new URL(originalUrl);
  } catch {
    return block;
  }
  if (parsed.protocol !== 'http:') return block;

  return {
    action: 'interstitial',
    canProceed: true,
    sessionExceptionHost: normaliseHost(parsed.hostname),
    failure,
  };
}
