import { describe, expect, it } from 'vitest';

import { getPrefDefinition } from '../prefs/schema.js';
import { gpcHeaderForRequest, gpcSignal } from './gpc.js';

describe('gpcSignal', () => {
  it('is on by default in the preference schema', () => {
    const pref = getPrefDefinition('privacy.globalPrivacyControl');
    expect(pref?.type).toBe('boolean');
    expect(pref?.default).toBe(true);
  });

  it('sends Sec-GPC: 1 and exposes true when enabled', () => {
    expect(gpcSignal(true)).toEqual({
      header: { name: 'Sec-GPC', value: '1' },
      navigatorValue: true,
    });
  });

  it('sends no header and exposes false when disabled', () => {
    expect(gpcSignal(false)).toEqual({ header: null, navigatorValue: false });
  });
});

describe('gpcHeaderForRequest', () => {
  it.each(['https://example.com/', 'http://example.com/a?b=1'])(
    'attaches the header to %s',
    (url) => {
      expect(gpcHeaderForRequest(url, true)).toEqual({
        name: 'Sec-GPC',
        value: '1',
      });
    },
  );

  it.each([
    'file:///C:/index.html',
    'chrome://aurelia/',
    'data:text/html,hi',
    'about:blank',
    'not a url',
    '',
  ])('attaches nothing to %s', (url) => {
    expect(gpcHeaderForRequest(url, true)).toBeNull();
  });

  it('attaches nothing when disabled', () => {
    expect(gpcHeaderForRequest('https://example.com/', false)).toBeNull();
  });
});
