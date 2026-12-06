/**
 * Navigation preparation.
 *
 * One entry point for the URL rewrites Aurelia applies to a top-level
 * navigation before the request is made, so the order is fixed in one place:
 *
 *  1. tracking parameters are stripped (`privacy.stripTrackingParameters`);
 *  2. the scheme is upgraded to HTTPS (`privacy.httpsOnlyMode`).
 *
 * Stripping runs first so that the upgraded request never carries the
 * parameters, including when the upgrade later fails and the user is shown an
 * interstitial for the original host.
 *
 * Missing or invalid preference values fall back to the schema defaults.
 *
 * This module is pure and is not yet wired into Chromium navigation.
 */
import { getPrefDefinition, type PrefValue } from '../prefs/schema.js';
import { stripTrackingParams } from '../privacy/tracking-params.js';
import {
  HTTPS_ONLY_MODES,
  decideHttpsUpgrade,
  type HttpsOnlyMode,
  type HttpsUpgradeReason,
} from './https-only.js';

export interface PrepareNavigationOptions {
  /** Hosts the user allowed over HTTP. */
  httpExceptionHosts?: readonly string[];
  /** Hosts whose URLs are never rewritten by parameter stripping. */
  trackingAllowlistHosts?: readonly string[];
}

export interface PreparedNavigation {
  /** URL to request. */
  url: string;
  /** The URL the user asked for, unchanged. */
  requestedUrl: string;
  /** Tracking parameters removed, in URL order. */
  removedParams: string[];
  /** Whether the scheme was upgraded to HTTPS. */
  upgraded: boolean;
  /** Why the scheme was or was not upgraded. */
  upgradeReason: HttpsUpgradeReason;
  /**
   * URL to hand to `decideHttpsFallback` if the upgraded request fails: the
   * `http://` URL after parameter stripping. `null` when nothing was upgraded.
   */
  fallbackUrl: string | null;
}

function readBoolean(
  prefs: Readonly<Record<string, PrefValue>>,
  key: string,
): boolean {
  const stored = prefs[key];
  if (typeof stored === 'boolean') return stored;
  return getPrefDefinition(key)?.default === true;
}

function readHttpsOnlyMode(
  prefs: Readonly<Record<string, PrefValue>>,
): HttpsOnlyMode {
  const stored = prefs['privacy.httpsOnlyMode'];
  const known = (HTTPS_ONLY_MODES as readonly string[]).includes(
    stored as string,
  );
  return known ? (stored as HttpsOnlyMode) : 'balanced';
}

/** Apply Aurelia's navigation rewrites to a URL. */
export function prepareNavigation(
  requestedUrl: string,
  prefs: Readonly<Record<string, PrefValue>> = {},
  options: PrepareNavigationOptions = {},
): PreparedNavigation {
  const stripped = stripTrackingParams(requestedUrl, {
    enabled: readBoolean(prefs, 'privacy.stripTrackingParameters'),
    ...(options.trackingAllowlistHosts === undefined
      ? {}
      : { allowlistHosts: options.trackingAllowlistHosts }),
  });

  const upgrade = decideHttpsUpgrade(stripped.url, {
    mode: readHttpsOnlyMode(prefs),
    ...(options.httpExceptionHosts === undefined
      ? {}
      : { exceptionHosts: options.httpExceptionHosts }),
  });
  const upgraded = upgrade.action === 'upgrade';

  return {
    url: upgrade.url,
    requestedUrl,
    removedParams: stripped.removed,
    upgraded,
    upgradeReason: upgrade.reason,
    fallbackUrl: upgraded ? stripped.url : null,
  };
}
