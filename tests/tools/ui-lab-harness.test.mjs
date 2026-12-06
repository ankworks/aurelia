// @vitest-environment jsdom
// Regression test for confirmed defects in the harness initialization:
// harness.js spread `tokens.color.accent` while the token object defines
// `accents`, so the DOMContentLoaded handler threw a TypeError and the page
// rendered only its static HTML — the UI looked "loaded" while doing
// nothing. The dynamic sections were also appended after the theme wiring
// ran (dead buttons, an empty #theme-display on load) and the appended
// section duplicated the #motion-mode id.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { REPO_ROOT } from '../../tools/chromium/lib/config.mjs';

const UI_LAB = path.join(REPO_ROOT, 'packages/ui-lab');

const sectionByHeading = (heading) =>
  [...document.querySelectorAll('main section')].find(
    (section) => section.querySelector('h2')?.textContent === heading,
  );

beforeAll(async () => {
  // jsdom does not implement matchMedia; the harness queries motion and
  // colour-scheme preferences while initializing.
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn((media) => ({
      matches: false,
      media,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    })),
  });

  const html = readFileSync(path.join(UI_LAB, 'index.html'), 'utf8');
  const body = /<body>([\s\S]*)<\/body>/.exec(html);
  expect(body, 'index.html must have a body').not.toBeNull();
  // jsdom does not execute module scripts, so the harness script tag is
  // dropped: the test drives harness.js itself through an explicit import.
  document.body.innerHTML = body[1].replace(/<script[\s\S]*?<\/script>/g, '');

  await import('../../packages/ui-lab/src/harness.js');
  // The harness initializes on DOMContentLoaded, which jsdom has already
  // fired before the import; dispatch it explicitly.
  document.dispatchEvent(new Event('DOMContentLoaded'));
});

describe('UI development harness initialization', () => {
  it('renders every design-token swatch the page declares', () => {
    // 4 surfaces + 2 texts + 4 accents + 1 border.
    expect(document.querySelectorAll('#surfaces .swatch')).toHaveLength(11);
    expect(document.querySelectorAll('#statuses .swatch')).toHaveLength(3);
    expect(document.querySelector('#surfaces .swatch-label')).not.toBeNull();
  });

  it('appends the component previews the harness promises', () => {
    expect(sectionByHeading('Browser Shell Layout Preview')).toBeDefined();
    expect(document.querySelector('aurelia-shell-preview')).not.toBeNull();
    expect(sectionByHeading('New Tab Preview')).toBeDefined();
    expect(sectionByHeading('Command Palette Preview')).toBeDefined();
    expect(document.querySelector('aurelia-newtab')).not.toBeNull();
  });

  it('reports the active theme and motion preference', () => {
    expect(document.getElementById('theme-display').textContent).toContain(
      'Current theme:',
    );
    expect(document.getElementById('motion-mode').textContent).toContain(
      'Reduced motion:',
    );
  });

  it('wires the theme buttons of the section it appends', () => {
    const appended = sectionByHeading('Theme & Accessibility');
    expect(appended).toBeDefined();

    appended.querySelector('[data-theme="dark"]').click();
    expect(document.documentElement.getAttribute('data-aurelia-theme')).toBe(
      'dark',
    );
    expect(document.getElementById('theme-display').textContent).toContain(
      'Current theme: dark',
    );

    appended.querySelector('[data-theme="light"]').click();
    expect(document.documentElement.getAttribute('data-aurelia-theme')).toBe(
      'light',
    );
  });

  it('keeps element ids unique after appending its sections', () => {
    expect(document.querySelectorAll('[id="motion-mode"]')).toHaveLength(1);
    expect(document.querySelectorAll('[id="theme-display"]')).toHaveLength(1);
  });
});
