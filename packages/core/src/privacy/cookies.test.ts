import { describe, expect, it } from 'vitest';

import { getPrefDefinition } from '../prefs/schema.js';
import {
  THIRD_PARTY_COOKIE_MODES,
  decideCookieAccess,
  isThirdPartyRequest,
} from './cookies.js';

describe('isThirdPartyRequest', () => {
  it.each([
    ['example.com', 'example.com', false],
    ['Example.com', 'example.COM.', false],
    ['example.com', 'tracker.net', true],
    ['example.com', 'notexample.com', true],
    ['example.com', 'example.com.evil.net', true],
    ['', 'example.com', true],
    ['example.com', '', true],
    ['', '', true],
  ] as const)('%s / %s -> %s', (top, request, expected) => {
    expect(isThirdPartyRequest(top, request)).toBe(expected);
  });
});

describe('decideCookieAccess', () => {
  it('matches the preference schema', () => {
    const pref = getPrefDefinition('privacy.thirdPartyCookies');
    expect(pref?.type).toBe('enum');
    if (pref?.type !== 'enum') return;
    expect([...pref.values]).toEqual([...THIRD_PARTY_COOKIE_MODES]);
    expect(pref.default).toBe('block-trackers');
  });

  it('never blocks first-party cookies in any mode', () => {
    for (const mode of THIRD_PARTY_COOKIE_MODES) {
      expect(
        decideCookieAccess({
          mode,
          topLevelSite: 'example.com',
          requestSite: 'example.com',
          isKnownTracker: true,
        }),
      ).toEqual({ action: 'allow', thirdParty: false, reason: 'first-party' });
    }
  });

  it('allows third-party cookies in allow mode, trackers included', () => {
    expect(
      decideCookieAccess({
        mode: 'allow',
        topLevelSite: 'example.com',
        requestSite: 'tracker.net',
        isKnownTracker: true,
      }),
    ).toEqual({ action: 'allow', thirdParty: true, reason: 'mode-allow' });
  });

  it('defaults to block-trackers', () => {
    const base = { topLevelSite: 'example.com', requestSite: 'cdn.net' };
    expect(decideCookieAccess({ ...base, isKnownTracker: true })).toEqual({
      action: 'block',
      thirdParty: true,
      reason: 'known-tracker',
    });
    expect(decideCookieAccess({ ...base, isKnownTracker: false })).toEqual({
      action: 'allow',
      thirdParty: true,
      reason: 'not-a-known-tracker',
    });
  });

  it('treats a missing tracker classification as not a tracker', () => {
    expect(
      decideCookieAccess({
        mode: 'block-trackers',
        topLevelSite: 'example.com',
        requestSite: 'cdn.net',
      }).action,
    ).toBe('allow');
  });

  it('blocks every third-party cookie in block-third-party', () => {
    expect(
      decideCookieAccess({
        mode: 'block-third-party',
        topLevelSite: 'example.com',
        requestSite: 'cdn.net',
        isKnownTracker: false,
      }),
    ).toEqual({ action: 'block', thirdParty: true, reason: 'third-party' });
  });

  it('honours a per-site exception in both blocking modes', () => {
    for (const mode of ['block-trackers', 'block-third-party'] as const) {
      expect(
        decideCookieAccess({
          mode,
          topLevelSite: 'Shop.example.',
          requestSite: 'pay.net',
          isKnownTracker: true,
          exceptionSites: ['shop.example'],
        }),
      ).toEqual({
        action: 'allow',
        thirdParty: true,
        reason: 'site-exception',
      });
    }
  });

  it('keys exceptions on the top-level site, not the embedded one', () => {
    expect(
      decideCookieAccess({
        mode: 'block-third-party',
        topLevelSite: 'example.com',
        requestSite: 'pay.net',
        exceptionSites: ['pay.net'],
      }).action,
    ).toBe('block');
  });

  it('matches exceptions exactly', () => {
    expect(
      decideCookieAccess({
        mode: 'block-third-party',
        topLevelSite: 'notexample.com',
        requestSite: 'pay.net',
        exceptionSites: ['example.com'],
      }).action,
    ).toBe('block');
  });

  it('blocks when the top-level site is unknown, even with an empty exception', () => {
    expect(
      decideCookieAccess({
        mode: 'block-third-party',
        topLevelSite: '',
        requestSite: 'pay.net',
        exceptionSites: [''],
      }),
    ).toEqual({ action: 'block', thirdParty: true, reason: 'third-party' });
  });
});
