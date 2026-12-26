/**
 * The renaming step must leave neither Helium's servers nor its product name
 * in what a user of the build sees. It is run here on the lines the vendored
 * patches add, because the Chromium tree is not available in CI.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import { REPO_ROOT } from '../../tools/chromium/lib/config.mjs';

const HELIUM = path.join(REPO_ROOT, 'chromium/upstream/helium');
const SCRIPT = path.join(REPO_ROOT, 'tools/ci/aurelia-rebrand.py');

/** Writes every line a patch adds to the file the patch adds it to. */
function treeFromPatches() {
  const root = mkdtempSync(path.join(tmpdir(), 'aurelia-rebrand-'));
  const series = readFileSync(path.join(HELIUM, 'patches/series'), 'utf8');
  for (const entry of series.split('\n')) {
    const name = entry.split('#')[0].trim();
    if (!name) continue;
    let target = null;
    const patch = readFileSync(path.join(HELIUM, 'patches', name), 'utf8');
    for (const line of patch.split('\n')) {
      if (line.startsWith('+++ b/')) {
        target = path.join(root, line.slice(6).trim());
        mkdirSync(path.dirname(target), { recursive: true });
      } else if (target && line.startsWith('+') && !line.startsWith('+++')) {
        appendFileSync(target, `${line.slice(1)}\n`);
      }
    }
  }
  return root;
}

function run(src) {
  return execFileSync(
    'python3',
    [SCRIPT, '--src', src, '--helium', HELIUM, '--skip-strings'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
}

describe('renaming the patched source to Aurelia', () => {
  let root;
  const read = (file) => readFileSync(path.join(root, file), 'utf8');

  beforeAll(() => {
    root = treeFromPatches();
    run(root);
    return () => rmSync(root, { recursive: true, force: true });
  });

  it("leaves none of Helium's server names in the patched files", () => {
    // grep exits with 1 when it finds nothing, which is the result wanted.
    const found = spawnSync(
      'grep',
      ['-rlE', 'helium\\.computer|helium\\.imput\\.net', root],
      { encoding: 'utf8' },
    );
    expect(found.stdout.trim()).toBe('');
    expect(found.status).toBe(1);
  }, 30_000);

  it('starts with the services switch off', () => {
    expect(read('chrome/browser/ui/browser_ui_prefs.cc')).toContain(
      'RegisterBooleanPref(prefs::kHeliumServicesEnabled, false)',
    );
  });

  it("names the product Aurelia and keeps Helium's copyright line", () => {
    const branding = read('chrome/app/theme/chromium/BRANDING');
    expect(branding).toContain('PRODUCT_FULLNAME=Aurelia\n');
    expect(branding).toContain('PRODUCT_SHORTNAME=Aurelia\n');
    expect(branding).toContain('The Helium Authors. All rights reserved.');
    expect(read('chrome/app/chrome_crash_reporter_client.cc')).toContain(
      'product_name = "Aurelia"',
    );
    expect(read('chrome/browser/helium_flag_entries.h')).not.toMatch(
      /\bHelium flag\b/,
    );
  });

  it('serves its own pages under aurelia://', () => {
    expect(read('content/public/common/url_constants.h')).toContain(
      'kHeliumUIScheme[] = "aurelia"',
    );
    expect(read('components/url_formatter/url_fixer.cc')).toContain(
      'kHeliumUIScheme[] = "aurelia"',
    );
    expect(read('components/omnibox/browser/builtin_provider.cc')).toContain(
      'replace(0, 6, u"aurelia")',
    );
    const found = spawnSync('grep', ['-rlE', '"helium"|helium://', root], {
      encoding: 'utf8',
    });
    // Only the comment in a string file, which the string pass rewrites.
    expect(found.stdout.trim().split('\n')).toEqual([
      path.join(root, 'chrome/app/settings_strings.grdp'),
    ]);
  });

  it('fails when a server address it expects is missing', () => {
    expect(() => run(root)).toThrow(/expected 1 of/);
  });
});

const read = (dir, file) => readFileSync(path.join(dir, file), 'utf8');

describe("Aurelia's logo", () => {
  it('replaces every logo file the upstream resource list installs', () => {
    const root = treeFromPatches();
    const branding = path.join(REPO_ROOT, 'chromium/branding');
    const output = execFileSync(
      'python3',
      [
        SCRIPT,
        '--src',
        root,
        '--helium',
        HELIUM,
        '--branding',
        branding,
        '--skip-strings',
      ],
      { encoding: 'utf8' },
    );
    expect(output).toMatch(/\d+ logo files/);
    expect(read(root, 'chrome/app/vector_icons/chrome_product.icon')).toBe(
      read(branding, 'product_logo.icon'),
    );
    for (const size of [16, 256]) {
      const png = readFileSync(
        path.join(root, `chrome/app/theme/chromium/product_logo_${size}.png`),
      );
      expect(png.readUInt32BE(16)).toBe(size);
    }
    rmSync(root, { recursive: true, force: true });
  });
});

describe('staged build wiring', () => {
  const stage = readFileSync(
    path.join(REPO_ROOT, 'tools/ci/helium-linux-stage.sh'),
    'utf8',
  );
  const entry = readFileSync(
    path.join(REPO_ROOT, 'tools/ci/helium-linux-entry.sh'),
    'utf8',
  );

  it('renames after the resources and before the build files', () => {
    const order = ['helium_resources', 'aurelia-rebrand.py', 'write_gn_args'];
    const at = order.map((word) =>
      entry.indexOf(`    ${word}`) >= 0
        ? entry.indexOf(`    ${word}`)
        : entry.indexOf(word),
    );
    expect(at.every((value) => value > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('ships the launcher under the Aurelia name', () => {
    expect(stage).toContain('mv "${stage}/helium" "${stage}/aurelia"');
    expect(stage).toContain('aurelia-rebrand.py" "${platform_dir}/');
  });
});
