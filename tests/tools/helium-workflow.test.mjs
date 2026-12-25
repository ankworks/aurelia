/**
 * The staged Linux build must stay a chain in which every part can hand over
 * to the next, and must build the Helium commit the repository vendored.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from '../../tools/chromium/lib/config.mjs';
import { loadUpstreamHelium } from '../../tools/chromium/upstream-helium.mjs';

const workflow = readFileSync(
  path.join(REPO_ROOT, 'tools/ci/workflows/chromium-helium-linux.yml'),
  'utf8',
);
const stage = readFileSync(
  path.join(REPO_ROOT, 'tools/ci/helium-linux-stage.sh'),
  'utf8',
);
const entry = readFileSync(
  path.join(REPO_ROOT, 'tools/ci/helium-linux-entry.sh'),
  'utf8',
);
const parts = [...workflow.matchAll(/^ {2}(part_\d\d):$/gm)].map((m) => m[1]);

describe('staged Linux build workflow', () => {
  it('starts only by hand, on a runner picked from a fixed list', () => {
    expect(workflow).toMatch(/^on:\n {2}workflow_dispatch:\n {4}inputs:/m);
    expect(workflow).not.toMatch(/^ {2}(push|pull_request|schedule):/m);
    const runners = [...workflow.matchAll(/runs-on: (.+)/g)].map((m) => m[1]);
    expect(new Set(runners)).toEqual(new Set(['${{ inputs.runner }}']));
    const options = workflow.split('options:\n')[1].split('\n\n')[0];
    expect(options.trim().split(/\s*- /).filter(Boolean)).toEqual([
      'ubuntu-24.04',
      'blacksmith-16vcpu-ubuntu-2404',
    ]);
    expect(workflow).toContain('default: ubuntu-24.04');
  });

  it('does not make a run on one machine wait for a run on the other', () => {
    expect(workflow).toContain(
      'group: chromium-helium-linux-${{ inputs.runner }}',
    );
  });

  it('chains every part to the one before it', () => {
    expect(parts).toHaveLength(8);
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
    expect(workflow.match(/run final$/gm)).toHaveLength(1);
    expect(workflow.match(/run build$/gm)).toHaveLength(7);
    expect(workflow.split('  part_08:')[1]).toContain('run final');
  });

  it('keeps each job inside the 6-hour limit with room to save the tree', () => {
    const limits = [...workflow.matchAll(/timeout-minutes: (\d+)/g)].map((m) =>
      Number(m[1]),
    );
    expect(Math.max(...limits)).toBeLessThan(360);
    const seconds = Number(stage.match(/AURELIA_BUILD_SECONDS:-(\d+)/)[1]);
    expect(seconds / 60).toBeLessThanOrEqual(350 - 60);
  });
});

describe('staged Linux build scripts', () => {
  it('builds the platform scripts at a recorded commit', () => {
    const upstream = loadUpstreamHelium();
    expect(upstream.linuxPlatform.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(upstream.linuxPlatform.repository).toBe(
      'https://github.com/imputnet/helium-linux',
    );
  });

  it('refuses to build patches that differ from the vendored copy', () => {
    expect(stage).toContain(
      'diff -r "${repo_root}/chromium/upstream/helium/patches" "${helium_dir}/patches"',
    );
    expect(stage).toMatch(/^set -euo pipefail$/m);
  });

  it('reports a part that ran out of time as running, not failed', () => {
    expect(entry).toContain('echo "status=running" >> "${GITHUB_OUTPUT}"');
    expect(entry).toContain('[ "${AURELIA_MODE}" != final ]');
  });
});
