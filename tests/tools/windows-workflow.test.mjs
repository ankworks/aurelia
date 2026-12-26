/**
 * The staged Windows build must stay a chain in which every part can hand over
 * to the next, rebrand to Aurelia, and produce the .exe installers.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from '../../tools/chromium/lib/config.mjs';
import { loadUpstreamHelium } from '../../tools/chromium/upstream-helium.mjs';

const workflow = readFileSync(
  path.join(REPO_ROOT, 'tools/ci/workflows/chromium-windows.yml'),
  'utf8',
);
const stage = readFileSync(
  path.join(REPO_ROOT, 'tools/ci/windows-stage.py'),
  'utf8',
);
const parts = [...workflow.matchAll(/^ {2}(part_\d\d):$/gm)].map((m) => m[1]);

describe('staged Windows build workflow', () => {
  it('starts only by hand, on a runner picked from a fixed list', () => {
    expect(workflow).toMatch(/^on:\n {2}workflow_dispatch:\n {4}inputs:/m);
    expect(workflow).not.toMatch(/^ {2}(push|pull_request|schedule):/m);
    const runners = [...workflow.matchAll(/runs-on: (.+)/g)].map((m) => m[1]);
    expect(new Set(runners)).toEqual(new Set(['${{ inputs.runner }}']));
    const options = workflow.split('options:\n')[1].split('\n\n')[0];
    expect(options.trim().split(/\s*- /).filter(Boolean)).toEqual([
      'windows-2025',
      'blacksmith-8vcpu-windows-2025',
      'blacksmith-16vcpu-windows-2025',
    ]);
    expect(workflow).toContain('default: windows-2025');
  });

  it('chains every part to the one before it', () => {
    expect(parts).toHaveLength(10);
    parts.forEach((name, index) => {
      const previous = index === 0 ? 'prepare' : parts[index - 1];
      const block = workflow.split(`  ${name}:\n`)[1].split('\n  part_')[0];
      expect(block).toContain(`needs: ${previous}\n`);
      if (index > 0) {
        expect(block).toContain(
          `if: needs.${previous}.outputs.status == 'running'`,
        );
      }
    });
  });

  it('lets only the last part fail on the time limit', () => {
    expect(workflow.match(/windows-stage\.py final$/gm)).toHaveLength(1);
    expect(workflow.match(/windows-stage\.py build$/gm)).toHaveLength(9);
    expect(workflow.split('  part_10:')[1]).toContain('windows-stage.py final');
  });

  it('keeps each job inside the 6-hour limit with room to save the tree', () => {
    const limits = [...workflow.matchAll(/timeout-minutes: (\d+)/g)].map((m) =>
      Number(m[1]),
    );
    expect(Math.max(...limits)).toBeLessThan(360);
    const seconds = Number(stage.match(/DEFAULT_BUILD_SECONDS = (\d+)/)[1]);
    expect(seconds / 60).toBeLessThanOrEqual(350 - 60);
  });
});

describe('staged Windows build script', () => {
  it('records the Windows platform commit and repository', () => {
    const upstream = loadUpstreamHelium();
    expect(upstream.windowsPlatform.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(upstream.windowsPlatform.repository).toBe(
      'https://github.com/imputnet/helium-windows',
    );
  });

  it('keeps git on the runner from rewriting line endings', () => {
    expect(stage).toContain("GIT_CONFIG_KEY_0='core.autocrlf'");
    expect(stage).toContain("GIT_CONFIG_VALUE_0='false'");
  });

  it("checks out the source the way the platform's own pin does", () => {
    expect(stage).toContain("'rev-parse', 'HEAD:helium-chromium'");
    expect(stage).toContain("CHECKOUT_SCRIPTS = ('utils/clone.py',");
    expect(stage).toContain('httplib2==0.22.0');
    expect(stage).toContain(
      "'-o', str(Path('build', 'src')), '-p', 'win64'], cwd=dest)",
    );
    expect(stage).not.toContain('Could not prune files');
  });

  it('keeps the build scripts importable for worker processes', () => {
    expect(stage).toContain('sys.path.insert(0, str(utils_dir))');
    expect(stage).not.toContain('sys.path.pop(');
  });

  it('treats 7-Zip warnings as success and errors as failure', () => {
    expect(stage).toContain('if code > 1:');
    expect(stage.match(/_sevenzip\(\[/g)).toHaveLength(2);
  });

  it('keeps the settings an official build implies', () => {
    expect(stage).toContain("'enable_precompiled_headers=false'");
    expect(stage).toContain("'dcheck_always_on=false'");
  });

  it('rebrands the browser and NSIS installer to Aurelia', () => {
    expect(stage).toContain('aurelia-rebrand.py');
    expect(stage).toContain('!define PRODUCT_NAME "Aurelia"');
    expect(stage).toContain('!define PRODUCT_PUBLISHER "ankworks"');
    expect(stage).toContain("replace('helium_', 'aurelia_')");
  });
});
