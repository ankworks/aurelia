/**
 * Global Privacy Control.
 *
 * GPC tells a site that the user does not want their data sold or shared. It
 * has two surfaces, both driven by `privacy.globalPrivacyControl`:
 *
 *  - the request header `Sec-GPC: 1`;
 *  - the script-visible `navigator.globalPrivacyControl`.
 *
 * When the preference is off the header is absent (never `Sec-GPC: 0`) and
 * the navigator property is `false`.
 *
 * The signal is the same for every site and every user who enables it, so it
 * adds one bit shared by all GPC users rather than a per-user identifier.
 *
 * This module is pure and is not yet wired into Chromium's network stack.
 */

export const GPC_HEADER_NAME = 'Sec-GPC';
export const GPC_HEADER_VALUE = '1';

export interface GpcSignal {
  /** Header to attach to requests, or `null` when GPC is off. */
  header: { name: string; value: string } | null;
  /** Value of `navigator.globalPrivacyControl`. */
  navigatorValue: boolean;
}

/** The GPC signal for the given preference value. */
export function gpcSignal(enabled: boolean): GpcSignal {
  return enabled
    ? {
        header: { name: GPC_HEADER_NAME, value: GPC_HEADER_VALUE },
        navigatorValue: true,
      }
    : { header: null, navigatorValue: false };
}

/**
 * The GPC header for one request, or `null`.
 *
 * Only `http:` and `https:` requests carry it; other schemes have no request
 * headers to speak of, and unparseable URLs get nothing.
 */
export function gpcHeaderForRequest(
  url: string,
  enabled: boolean,
): { name: string; value: string } | null {
  if (!enabled) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  return { name: GPC_HEADER_NAME, value: GPC_HEADER_VALUE };
}
