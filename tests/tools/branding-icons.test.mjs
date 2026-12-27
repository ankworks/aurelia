/**
 * Chromium pastes every .icon file into a C++ array, so each command line but
 * the last must end with a comma. A missing one only shows up hours into the
 * compile (components/vector_icons).
 */
import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from '../../tools/chromium/lib/config.mjs';

const DIR = path.join(REPO_ROOT, 'chromium/branding');
const ICONS = fs.readdirSync(DIR).filter((name) => name.endsWith('.icon'));

describe('branding .icon files', () => {
  it('finds the icons', () => {
    expect(ICONS.length).toBeGreaterThan(0);
  });

  it.each(ICONS)('%s is a valid C++ initializer list', (name) => {
    const lines = fs
      .readFileSync(path.join(DIR, name), 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('//'));
    const missing = lines.slice(0, -1).filter((line) => !line.endsWith(','));
    expect(missing).toEqual([]);
    expect(lines.at(-1)).toBe('CLOSE');
  });
});
