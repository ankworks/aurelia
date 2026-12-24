#!/usr/bin/env node
/**
 * The vendored Helium patch set.
 *
 * Aurelia builds on Helium (https://github.com/imputnet/helium, GPL-3.0): its
 * patches are copied, unchanged, into `chromium/upstream/helium/` at the commit
 * recorded in `config/upstream_helium.json`. Aurelia's own changes go in
 * `chromium/patches/` and `chromium/overlay/`, never into the vendored copy.
 *
 * Usage:
 *   node tools/chromium/upstream-helium.mjs           # check the vendored copy
 *   node tools/chromium/upstream-helium.mjs --fetch   # replace it from upstream
 *   node tools/chromium/upstream-helium.mjs --digest  # print the tree digest
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { REPO_ROOT, loadConfig } from './lib/config.mjs';

export const UPSTREAM_HELIUM_CONFIG = path.join(
  REPO_ROOT,
  'config',
  'upstream_helium.json',
);

export function loadUpstreamHelium(file = UPSTREAM_HELIUM_CONFIG) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function vendorDirectory(upstream) {
  return path.join(REPO_ROOT, upstream.directory);
}

/** Every file under a directory, as sorted paths with forward slashes. */
export function listFiles(directory) {
  const found = [];
  const walk = (relative) => {
    const entries = readdirSync(path.join(directory, relative), {
      withFileTypes: true,
    });
    for (const entry of entries) {
      const child = relative === '' ? entry.name : `${relative}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else found.push(child);
    }
  };
  walk('');
  return found.sort();
}

/**
 * One digest for a whole tree: SHA-256 over each path and its content hash.
 * A changed, added, removed or renamed file changes it.
 */
export function treeDigest(directory) {
  const hash = createHash('sha256');
  for (const file of listFiles(directory)) {
    const content = createHash('sha256')
      .update(readFileSync(path.join(directory, file)))
      .digest('hex');
    hash.update(`${file}\0${content}\n`);
  }
  return hash.digest('hex');
}

/** The patches Helium applies, in order. */
export function readSeries(directory) {
  return readFileSync(path.join(directory, 'patches', 'series'), 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
}

/** `155.0.8059.40` and `155.0.8059.39` share the build `155.0.8059`. */
export function chromiumBuild(version) {
  return version.split('.').slice(0, 3).join('.');
}

/**
 * Check the vendored copy against its record.
 *
 * @returns {string[]} problems; empty when the copy is the recorded one
 */
export function validateUpstreamHelium(upstream, { pinnedVersion } = {}) {
  const problems = [];
  if (!/^[0-9a-f]{40}$/.test(upstream.commit ?? '')) {
    problems.push('commit must be a full 40-character hash, not a branch');
  }
  if (
    pinnedVersion !== undefined &&
    chromiumBuild(upstream.chromiumVersion) !== chromiumBuild(pinnedVersion)
  ) {
    problems.push(
      `Helium at this commit targets Chromium ${upstream.chromiumVersion}, but the pin is ${pinnedVersion}; vendor a Helium commit for the pinned build`,
    );
  }
  const directory = vendorDirectory(upstream);
  if (!existsSync(directory)) {
    problems.push(`${upstream.directory} is missing; run with --fetch`);
    return problems;
  }
  for (const file of upstream.licenseFiles) {
    if (!existsSync(path.join(directory, file))) {
      problems.push(`licence file ${file} is missing from the vendored copy`);
    }
  }
  const series = readSeries(directory);
  if (series.length !== upstream.patchCount) {
    problems.push(
      `series lists ${series.length} patches, the record says ${upstream.patchCount}`,
    );
  }
  for (const patch of series) {
    if (!existsSync(path.join(directory, 'patches', patch))) {
      problems.push(`series names ${patch}, which is not in the vendored copy`);
    }
  }
  const digest = treeDigest(directory);
  if (digest !== upstream.treeSha256) {
    problems.push(
      `vendored files do not match the record (digest ${digest}); they must stay unchanged, Aurelia's changes belong in chromium/patches`,
    );
  }
  return problems;
}

/** Replace the vendored copy with the recorded upstream commit. */
export function fetchUpstreamHelium(upstream) {
  const checkout = mkdtempSync(path.join(tmpdir(), 'aurelia-helium-'));
  const git = (...args) =>
    execFileSync('git', args, { cwd: checkout, stdio: 'pipe' });
  try {
    git('init', '--quiet');
    git('fetch', '--quiet', '--depth', '1', upstream.repository, upstream.commit);
    git('checkout', '--quiet', 'FETCH_HEAD');
    const directory = vendorDirectory(upstream);
    rmSync(directory, { recursive: true, force: true });
    for (const entry of upstream.paths) {
      cpSync(path.join(checkout, entry), path.join(directory, entry), {
        recursive: true,
      });
    }
    return directory;
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
}

function main(argv) {
  const upstream = loadUpstreamHelium();
  if (argv.includes('--fetch')) {
    console.log(`vendored ${fetchUpstreamHelium(upstream)}`);
  }
  if (argv.includes('--digest')) {
    console.log(treeDigest(vendorDirectory(upstream)));
    return 0;
  }
  const problems = validateUpstreamHelium(upstream, {
    pinnedVersion: loadConfig().chromium.version,
  });
  for (const problem of problems) console.error(problem);
  if (problems.length === 0) {
    console.log(
      `helium ${upstream.commit.slice(0, 10)}: ${upstream.patchCount} patches for Chromium ${upstream.chromiumVersion}`,
    );
  }
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
