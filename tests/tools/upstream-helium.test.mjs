/**
 * The vendored Helium patch set must be the recorded upstream commit,
 * unchanged, and must target the pinned Chromium build.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { loadConfig } from '../../tools/chromium/lib/config.mjs';
import {
  chromiumBuild,
  listFiles,
  loadUpstreamHelium,
  readSeries,
  treeDigest,
  validateUpstreamHelium,
  vendorDirectory,
} from '../../tools/chromium/upstream-helium.mjs';

const upstream = loadUpstreamHelium();
const pinnedVersion = loadConfig().chromium.version;

function tree(files) {
  const directory = mkdtempSync(path.join(tmpdir(), 'aurelia-tree-'));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
    writeFileSync(path.join(directory, name), text);
  }
  return directory;
}

describe('vendored Helium patch set', () => {
  it('is the recorded commit, unchanged, for the pinned Chromium build', () => {
    expect(validateUpstreamHelium(upstream, { pinnedVersion })).toEqual([]);
  });

  it('carries both licences it is distributed under', () => {
    const files = listFiles(vendorDirectory(upstream));
    expect(files).toContain('LICENSE');
    expect(files).toContain('LICENSE.ungoogled_chromium');
  });

  it('includes the patches the owner asked for', () => {
    const series = readSeries(vendorDirectory(upstream));
    expect(series).toContain('ungoogled-chromium/extensions-manifestv2.patch');
    expect(series).toContain('helium/core/ublock-install-as-component.patch');
  });

  it('refuses a Helium commit made for another Chromium build', () => {
    const problems = validateUpstreamHelium(upstream, {
      pinnedVersion: '159.0.8154.112',
    });
    expect(problems.join('\n')).toContain('vendor a Helium commit');
  });

  it('refuses a branch name in place of a commit', () => {
    const problems = validateUpstreamHelium({ ...upstream, commit: 'main' });
    expect(problems.join('\n')).toContain('full 40-character hash');
  });

  it('notices a vendored file that was edited', () => {
    const problems = validateUpstreamHelium({
      ...upstream,
      treeSha256: '0'.repeat(64),
    });
    expect(problems.join('\n')).toContain('must stay unchanged');
  });
});

describe('tree digest', () => {
  it('is the same for the same files', () => {
    const files = { 'a.patch': 'one', 'dir/b.patch': 'two' };
    expect(treeDigest(tree(files))).toBe(treeDigest(tree(files)));
  });

  it('changes when a file changes, moves or is added', () => {
    const base = treeDigest(tree({ 'a.patch': 'one', 'dir/b.patch': 'two' }));
    const edited = treeDigest(tree({ 'a.patch': 'ONE', 'dir/b.patch': 'two' }));
    const moved = treeDigest(tree({ 'a.patch': 'one', 'b.patch': 'two' }));
    const added = treeDigest(
      tree({ 'a.patch': 'one', 'dir/b.patch': 'two', 'c.patch': '' }),
    );
    expect(new Set([base, edited, moved, added]).size).toBe(4);
  });
});

describe('helpers', () => {
  it('reads a series without blank lines and comments', () => {
    const directory = tree({
      'patches/series': 'a.patch\n\n# note\n  dir/b.patch  \n',
    });
    expect(readSeries(directory)).toEqual(['a.patch', 'dir/b.patch']);
  });

  it('compares Chromium versions by build, ignoring the patch level', () => {
    expect(chromiumBuild('155.0.8059.40')).toBe(chromiumBuild('155.0.8059.39'));
    expect(chromiumBuild('155.0.8059.40')).not.toBe(
      chromiumBuild('156.0.8078.47'),
    );
  });
});
