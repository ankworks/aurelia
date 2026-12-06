import { describe, expect, it } from 'vitest';

import { defaultPrefs } from '../prefs/schema.js';
import { decideHttpsFallback } from './https-only.js';
import { prepareNavigation } from './navigation.js';

describe('prepareNavigation', () => {
  it('strips tracking parameters and upgrades with default preferences', () => {
    expect(
      prepareNavigation('http://example.com/p?id=7&utm_source=x&fbclid=y#top'),
    ).toEqual({
      url: 'https://example.com/p?id=7#top',
      requestedUrl: 'http://example.com/p?id=7&utm_source=x&fbclid=y#top',
      removedParams: ['utm_source', 'fbclid'],
      upgraded: true,
      upgradeReason: 'upgraded',
      fallbackUrl: 'http://example.com/p?id=7#top',
    });
  });

  it('behaves the same with an explicit default preference snapshot', () => {
    const url = 'http://example.com/?gclid=1';
    expect(prepareNavigation(url, defaultPrefs())).toEqual(
      prepareNavigation(url),
    );
  });

  it('leaves an already clean https URL untouched', () => {
    const url = 'https://example.com/a?b=1';
    expect(prepareNavigation(url)).toEqual({
      url,
      requestedUrl: url,
      removedParams: [],
      upgraded: false,
      upgradeReason: 'not-http',
      fallbackUrl: null,
    });
  });

  it('respects privacy.stripTrackingParameters = false', () => {
    const prepared = prepareNavigation('http://example.com/?utm_source=x', {
      'privacy.stripTrackingParameters': false,
    });
    expect(prepared.url).toBe('https://example.com/?utm_source=x');
    expect(prepared.removedParams).toEqual([]);
  });

  it('respects privacy.httpsOnlyMode = off', () => {
    const prepared = prepareNavigation('http://example.com/?utm_source=x', {
      'privacy.httpsOnlyMode': 'off',
    });
    expect(prepared.url).toBe('http://example.com/');
    expect(prepared.upgraded).toBe(false);
    expect(prepared.upgradeReason).toBe('mode-off');
    expect(prepared.fallbackUrl).toBeNull();
  });

  it('falls back to balanced for an invalid stored mode', () => {
    for (const stored of ['STRICT', '', 3, true]) {
      const prepared = prepareNavigation('http://192.168.1.1/', {
        'privacy.httpsOnlyMode': stored,
      });
      expect(prepared.upgradeReason).toBe('private-host');
    }
  });

  it('upgrades private hosts in strict mode', () => {
    expect(
      prepareNavigation('http://192.168.1.1/', {
        'privacy.httpsOnlyMode': 'strict',
      }).url,
    ).toBe('https://192.168.1.1/');
  });

  it('still strips parameters on hosts that are not upgraded', () => {
    const prepared = prepareNavigation(
      'http://localhost:3000/?utm_medium=x&q=1',
    );
    expect(prepared.url).toBe('http://localhost:3000/?q=1');
    expect(prepared.upgradeReason).toBe('loopback');
  });

  it('honours an HTTP exception host', () => {
    const prepared = prepareNavigation(
      'http://legacy.example.com/?utm_source=x',
      {},
      { httpExceptionHosts: ['legacy.example.com'] },
    );
    expect(prepared.url).toBe('http://legacy.example.com/');
    expect(prepared.upgradeReason).toBe('user-exception');
  });

  it('honours a tracking allowlist host but still upgrades it', () => {
    const prepared = prepareNavigation(
      'http://pay.example.com/?utm_source=x',
      {},
      { trackingAllowlistHosts: ['pay.example.com'] },
    );
    expect(prepared.url).toBe('https://pay.example.com/?utm_source=x');
    expect(prepared.removedParams).toEqual([]);
  });

  it.each(['chrome://aurelia/', 'about:blank', 'not a url', ''])(
    'returns %s unchanged',
    (url) => {
      const prepared = prepareNavigation(url);
      expect(prepared.url).toBe(url);
      expect(prepared.upgraded).toBe(false);
      expect(prepared.removedParams).toEqual([]);
    },
  );

  it('the fallback URL never carries the stripped parameters', () => {
    const prepared = prepareNavigation('http://example.com/?utm_source=x&id=1');
    expect(prepared.fallbackUrl).toBe('http://example.com/?id=1');
    const fallback = decideHttpsFallback(
      prepared.fallbackUrl ?? '',
      'connection-failed',
    );
    expect(fallback).toMatchObject({
      action: 'interstitial',
      sessionExceptionHost: 'example.com',
    });
  });
});
