/**
 * Service defaults: the decisions file must stay usable, tied to the pinned
 * Chromium revision, and must render the files Chromium reads.
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { loadConfig } from '../../tools/chromium/lib/config.mjs';
import {
  loadServiceDefaults,
  renderExternalExtension,
  renderFiles,
  renderPolicies,
  validateServiceDefaults,
  writeFiles,
} from '../../tools/chromium/service-defaults.mjs';

const defaults = loadServiceDefaults();
const pinnedRevision = loadConfig().chromium.revision;

/** A copy of the real file with one change, so a failure names one rule. */
function changed(change) {
  const copy = structuredClone(defaults);
  change(copy);
  return copy;
}

describe('service defaults file', () => {
  it('is valid at the pinned Chromium revision', () => {
    expect(validateServiceDefaults(defaults, { pinnedRevision })).toEqual([]);
  });

  it('asks for a new check when the pin moves', () => {
    const problems = validateServiceDefaults(defaults, {
      pinnedRevision: 'a'.repeat(40),
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('check them again');
  });

  it('refuses a policy listed twice', () => {
    const copy = changed((file) => file.policies.push(file.policies[0]));
    expect(validateServiceDefaults(copy).join('\n')).toContain('listed twice');
  });

  it('refuses a policy whose definition names another policy', () => {
    const copy = changed((file) => {
      file.policies[0].definition = 'Miscellaneous/SyncDisabled.yaml';
    });
    expect(validateServiceDefaults(copy).join('\n')).toContain(
      'definition must be the path',
    );
  });

  it('refuses a level Chromium does not have', () => {
    const copy = changed((file) => {
      file.policies[0].level = 'suggested';
    });
    expect(validateServiceDefaults(copy).join('\n')).toContain(
      'mandatory or recommended',
    );
  });

  it('refuses a value that is not a boolean or an integer', () => {
    const copy = changed((file) => {
      file.policies[0].value = 'false';
    });
    expect(validateServiceDefaults(copy).join('\n')).toContain(
      'boolean or an integer',
    );
  });

  it('refuses an entry without a reason', () => {
    const copy = changed((file) => {
      file.policies[0].reason = ' ';
      file.extensions[0].reason = '';
    });
    const problems = validateServiceDefaults(copy);
    expect(problems.filter((p) => p.includes('needs a reason'))).toHaveLength(
      2,
    );
  });

  it('refuses a malformed extension id and a plain-http update address', () => {
    const copy = changed((file) => {
      file.extensions[0].id = 'not-an-id';
      file.extensions[1].updateUrl = 'http://example.test/crx';
    });
    const text = validateServiceDefaults(copy).join('\n');
    expect(text).toContain('not a Chromium extension id');
    expect(text).toContain('https address');
  });
});

describe('owner decisions', () => {
  const mandatory = renderPolicies(defaults, 'mandatory');
  const recommended = renderPolicies(defaults, 'recommended');

  it('switches off Google sign-in, sync and casting for good', () => {
    expect(mandatory).toMatchObject({
      BrowserSignin: 0,
      SyncDisabled: true,
      EnableMediaRouter: false,
    });
  });

  it('switches off AI features and reporting to Google for good', () => {
    expect(mandatory).toMatchObject({
      GenAiDefaultSettings: 2,
      GeminiSettings: 1,
      AIModeSettings: 1,
      MetricsReportingEnabled: false,
      UrlKeyedAnonymizedDataCollectionEnabled: false,
    });
  });

  it('leaves translation, background mode, captions and passwords for the user to turn back on', () => {
    expect(recommended).toEqual({
      TranslateEnabled: false,
      BackgroundModeEnabled: false,
      LiveCaptionEnabled: false,
      PasswordManagerEnabled: false,
    });
  });

  it('puts every policy in exactly one file', () => {
    const names = [...Object.keys(mandatory), ...Object.keys(recommended)];
    expect(names.toSorted()).toEqual(
      defaults.policies.map((policy) => policy.name).toSorted(),
    );
  });

  it('turns the built-in password manager off only while a replacement is installed', () => {
    expect(recommended.PasswordManagerEnabled).toBe(false);
    expect(defaults.extensions.map((extension) => extension.name)).toContain(
      'Bitwarden Password Manager',
    );
  });

  it('lists no policy the pinned revision has deprecated', () => {
    const deprecated = [
      'ExtensionManifestV2Availability',
      'LensOverlaySettings',
      'OptimizationGuideFetchingEnabled',
      'PrivacySandboxAdMeasurementEnabled',
      'PrivacySandboxAdTopicsEnabled',
      'PrivacySandboxPromptEnabled',
      'PrivacySandboxSiteEnabledAdsEnabled',
      'PromotionalTabsEnabled',
    ];
    const names = defaults.policies.map((policy) => policy.name);
    expect(names.filter((name) => deprecated.includes(name))).toEqual([]);
  });
});

describe('rendered files', () => {
  it('writes an external-extension file per extension', () => {
    expect(renderExternalExtension(defaults.extensions[0])).toEqual({
      external_update_url: 'https://clients2.google.com/service/update2/crx',
    });
    const paths = renderFiles(defaults).map((file) => file.path);
    expect(paths).toEqual([
      'policies/managed/aurelia.json',
      'policies/recommended/aurelia.json',
      'extensions/ddkjiahejlhfcafbddmgiahcphecmpfh.json',
      'extensions/nngceckbapebfimnlniiiahkandclblb.json',
    ]);
  });

  it('writes files that parse back to the rendered values', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'aurelia-services-'));
    const written = writeFiles(defaults, directory);
    expect(written).toHaveLength(4);
    const managed = JSON.parse(
      readFileSync(
        path.join(directory, 'policies/managed/aurelia.json'),
        'utf8',
      ),
    );
    expect(managed).toEqual(renderPolicies(defaults, 'mandatory'));
  });
});
