import { describe, expect, it } from 'vitest';

import { getPrefDefinition } from '../prefs/schema.js';
import {
  HTTPS_ONLY_MODES,
  classifyHostLocality,
  decideHttpsFallback,
  decideHttpsUpgrade,
} from './https-only.js';

describe('classifyHostLocality', () => {
  it.each([
    ['localhost', 'loopback'],
    ['LOCALHOST', 'loopback'],
    ['localhost.', 'loopback'],
    ['app.localhost', 'loopback'],
    ['127.0.0.1', 'loopback'],
    ['127.8.9.10', 'loopback'],
    ['[::1]', 'loopback'],
    ['[::ffff:7f00:1]', 'loopback'],
  ] as const)('%s -> %s', (host, expected) => {
    expect(classifyHostLocality(host)).toBe(expected);
  });

  it.each([
    ['10.0.0.5', 'private'],
    ['172.16.0.1', 'private'],
    ['172.31.255.255', 'private'],
    ['192.168.1.1', 'private'],
    ['169.254.10.10', 'private'],
    ['100.64.0.1', 'private'],
    ['0.0.0.0', 'private'],
    ['[fd12:3456::1]', 'private'],
    ['[fe80::1]', 'private'],
    ['[::]', 'private'],
    ['[::ffff:c0a8:101]', 'private'],
    ['router', 'private'],
    ['printer.local', 'private'],
    ['nas.home.arpa', 'private'],
    ['build.internal', 'private'],
    ['site.test', 'private'],
    ['', 'private'],
  ] as const)('%s -> %s', (host, expected) => {
    expect(classifyHostLocality(host)).toBe(expected);
  });

  it.each([
    ['example.com', 'public'],
    ['example.com.', 'public'],
    ['8.8.8.8', 'public'],
    ['172.32.0.1', 'public'],
    ['172.15.0.1', 'public'],
    ['100.128.0.1', 'public'],
    ['[2001:db8::1]', 'public'],
    ['[::ffff:808:808]', 'public'],
    // Look-alikes must not be treated as local.
    ['localhost.example.com', 'public'],
    ['notlocalhost', 'private'],
    ['mylocal', 'private'],
    ['example.localx', 'public'],
    ['127.0.0.1.example.com', 'public'],
    ['999.1.1.1', 'public'],
  ] as const)('%s -> %s', (host, expected) => {
    expect(classifyHostLocality(host)).toBe(expected);
  });
});

describe('decideHttpsUpgrade', () => {
  it('defaults to balanced and upgrades a public host', () => {
    expect(decideHttpsUpgrade('http://example.com/a?b=1#c')).toEqual({
      action: 'upgrade',
      url: 'https://example.com/a?b=1#c',
      reason: 'upgraded',
    });
  });

  it('matches the preference schema', () => {
    const pref = getPrefDefinition('privacy.httpsOnlyMode');
    expect(pref?.type).toBe('enum');
    if (pref?.type !== 'enum') return;
    expect([...pref.values]).toEqual([...HTTPS_ONLY_MODES]);
    expect(pref.default).toBe('balanced');
  });

  it('keeps an explicit port and drops the default one', () => {
    expect(decideHttpsUpgrade('http://example.com:8080/x').url).toBe(
      'https://example.com:8080/x',
    );
    expect(decideHttpsUpgrade('http://example.com:80/x').url).toBe(
      'https://example.com/x',
    );
  });

  it('does nothing when the mode is off', () => {
    const url = 'http://example.com/';
    expect(decideHttpsUpgrade(url, { mode: 'off' })).toEqual({
      action: 'none',
      url,
      reason: 'mode-off',
    });
  });

  it.each([
    'https://example.com/',
    'ftp://example.com/',
    'file:///C:/index.html',
    'chrome://aurelia/',
    'about:blank',
    'data:text/html,hi',
    'example.com',
    '/relative',
    '',
    'http://',
  ])('leaves %s alone', (url) => {
    for (const mode of HTTPS_ONLY_MODES) {
      const decision = decideHttpsUpgrade(url, { mode });
      expect(decision.action).toBe('none');
      expect(decision.url).toBe(url);
      expect(decision.reason).toBe('not-http');
    }
  });

  it.each([
    'http://localhost:3000/',
    'http://127.0.0.1/',
    'http://[::1]:8080/',
  ])('never upgrades loopback %s', (url) => {
    for (const mode of ['balanced', 'strict'] as const) {
      expect(decideHttpsUpgrade(url, { mode })).toEqual({
        action: 'none',
        url,
        reason: 'loopback',
      });
    }
  });

  it.each(['http://192.168.1.1/', 'http://router/', 'http://nas.local/'])(
    'leaves private host %s alone in balanced but upgrades it in strict',
    (url) => {
      expect(decideHttpsUpgrade(url, { mode: 'balanced' })).toEqual({
        action: 'none',
        url,
        reason: 'private-host',
      });
      const strict = decideHttpsUpgrade(url, { mode: 'strict' });
      expect(strict.action).toBe('upgrade');
      expect(strict.url.startsWith('https://')).toBe(true);
    },
  );

  it('honours an explicit host exception in balanced and strict', () => {
    const url = 'http://legacy.example.com/';
    for (const mode of ['balanced', 'strict'] as const) {
      expect(
        decideHttpsUpgrade(url, {
          mode,
          exceptionHosts: ['Legacy.Example.com.'],
        }),
      ).toEqual({ action: 'none', url, reason: 'user-exception' });
    }
  });

  it('matches exceptions exactly, not by suffix', () => {
    const options = { exceptionHosts: ['example.com'] };
    expect(decideHttpsUpgrade('http://www.example.com/', options).action).toBe(
      'upgrade',
    );
    expect(
      decideHttpsUpgrade('http://example.com.evil.net/', options).action,
    ).toBe('upgrade');
    expect(decideHttpsUpgrade('http://notexample.com/', options).action).toBe(
      'upgrade',
    );
  });

  it('preserves credentials, query and fragment byte-for-byte', () => {
    expect(
      decideHttpsUpgrade('http://user:pw@example.com/p%20q?x=%2F&y#frag').url,
    ).toBe('https://user:pw@example.com/p%20q?x=%2F&y#frag');
  });

  it('handles an upper-case scheme and host', () => {
    expect(decideHttpsUpgrade('HTTP://EXAMPLE.COM/Path').url).toBe(
      'https://example.com/Path',
    );
  });
});

describe('decideHttpsFallback', () => {
  it('shows a proceedable interstitial in balanced', () => {
    expect(
      decideHttpsFallback('http://Example.com:8080/x', 'connection-failed'),
    ).toEqual({
      action: 'interstitial',
      canProceed: true,
      sessionExceptionHost: 'example.com',
      failure: 'connection-failed',
    });
  });

  it('blocks without a continue option in strict', () => {
    expect(
      decideHttpsFallback('http://example.com/', 'certificate-error', 'strict'),
    ).toEqual({
      action: 'block',
      canProceed: false,
      sessionExceptionHost: null,
      failure: 'certificate-error',
    });
  });

  it('fails closed when called with mode off or a non-http URL', () => {
    expect(
      decideHttpsFallback('http://example.com/', 'timeout', 'off').action,
    ).toBe('block');
    expect(decideHttpsFallback('https://example.com/', 'timeout').action).toBe(
      'block',
    );
    expect(decideHttpsFallback('not a url', 'timeout').canProceed).toBe(false);
  });

  it('never offers a silent downgrade for any mode or failure', () => {
    for (const mode of HTTPS_ONLY_MODES) {
      for (const failure of [
        'connection-failed',
        'timeout',
        'certificate-error',
      ] as const) {
        const decision = decideHttpsFallback(
          'http://example.com/',
          failure,
          mode,
        );
        expect(['interstitial', 'block']).toContain(decision.action);
      }
    }
  });

  it('continuing from the interstitial stops the upgrade loop', () => {
    const url = 'http://legacy.example.com/page';
    expect(decideHttpsUpgrade(url).action).toBe('upgrade');
    const fallback = decideHttpsFallback(url, 'connection-failed');
    expect(fallback.sessionExceptionHost).not.toBeNull();
    const retry = decideHttpsUpgrade(url, {
      exceptionHosts: [fallback.sessionExceptionHost ?? ''],
    });
    expect(retry).toEqual({ action: 'none', url, reason: 'user-exception' });
  });
});
