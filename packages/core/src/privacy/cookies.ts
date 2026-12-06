/**
 * Third-party cookie policy.
 *
 * Decides whether a request may read or write cookies, driven by the
 * `privacy.thirdPartyCookies` preference:
 *
 *  - `allow`             - third-party cookies are allowed;
 *  - `block-trackers`    - third-party cookies are blocked only for requests
 *                          the caller identifies as known trackers;
 *  - `block-third-party` - every third-party cookie is blocked.
 *
 * First-party cookies are never blocked by this policy.
 *
 * "Site" means the registrable domain (eTLD+1). Computing it needs the Public
 * Suffix List, which Chromium already has, so this module takes sites as
 * input and never derives them from hostnames.
 *
 * `block-trackers` depends on a tracker classification that Aurelia does not
 * ship yet. Until a list exists the caller passes `isKnownTracker: false` and
 * the mode behaves like `allow`. That gap is deliberate and visible here
 * rather than hidden behind a guess.
 *
 * This module is pure and is not yet wired into Chromium's cookie settings.
 */

export type ThirdPartyCookieMode =
  'allow' | 'block-trackers' | 'block-third-party';

export const THIRD_PARTY_COOKIE_MODES: readonly ThirdPartyCookieMode[] = [
  'allow',
  'block-trackers',
  'block-third-party',
];

export interface CookieAccessRequest {
  /** Value of `privacy.thirdPartyCookies`. Defaults to `block-trackers`. */
  mode?: ThirdPartyCookieMode;
  /** Registrable domain of the top-level page, e.g. `example.com`. */
  topLevelSite: string;
  /** Registrable domain of the request that wants cookies. */
  requestSite: string;
  /** Whether the request's site is on a tracker list. Defaults to false. */
  isKnownTracker?: boolean;
  /**
   * Top-level sites on which the user allowed third-party cookies
   * ("this site needs them to work"). Matching is exact on the site.
   */
  exceptionSites?: readonly string[];
}

export type CookieAccessReason =
  | 'first-party'
  | 'mode-allow'
  | 'site-exception'
  | 'not-a-known-tracker'
  | 'known-tracker'
  | 'third-party';

export interface CookieAccessDecision {
  action: 'allow' | 'block';
  thirdParty: boolean;
  reason: CookieAccessReason;
}

function normaliseSite(site: string): string {
  const lowered = site.trim().toLowerCase();
  return lowered.endsWith('.') ? lowered.slice(0, -1) : lowered;
}

/**
 * True when the request is third-party relative to the top-level page.
 * An empty site (an opaque origin, or a caller that could not determine the
 * site) is treated as third-party, so missing information blocks rather than
 * allows.
 */
export function isThirdPartyRequest(
  topLevelSite: string,
  requestSite: string,
): boolean {
  const top = normaliseSite(topLevelSite);
  const request = normaliseSite(requestSite);
  if (top === '' || request === '') return true;
  return top !== request;
}

/** Decide whether a request may use cookies. */
export function decideCookieAccess(
  request: CookieAccessRequest,
): CookieAccessDecision {
  const mode = request.mode ?? 'block-trackers';
  const thirdParty = isThirdPartyRequest(
    request.topLevelSite,
    request.requestSite,
  );
  if (!thirdParty) {
    return { action: 'allow', thirdParty: false, reason: 'first-party' };
  }
  if (mode === 'allow') {
    return { action: 'allow', thirdParty: true, reason: 'mode-allow' };
  }

  const top = normaliseSite(request.topLevelSite);
  const exceptions = request.exceptionSites ?? [];
  if (
    top !== '' &&
    exceptions.some((exception) => normaliseSite(exception) === top)
  ) {
    return { action: 'allow', thirdParty: true, reason: 'site-exception' };
  }

  if (mode === 'block-trackers') {
    return request.isKnownTracker === true
      ? { action: 'block', thirdParty: true, reason: 'known-tracker' }
      : { action: 'allow', thirdParty: true, reason: 'not-a-known-tracker' };
  }
  return { action: 'block', thirdParty: true, reason: 'third-party' };
}
