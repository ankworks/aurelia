#!/usr/bin/env node
/**
 * Service defaults: which Chromium services Aurelia switches off, and which
 * extensions it installs in their place.
 *
 * `config/service_defaults.json` holds the decisions. This module checks that
 * file and renders the files a package ships:
 *
 *   policies/managed/aurelia.json       policies the user cannot change
 *   policies/recommended/aurelia.json   defaults the user can change
 *   extensions/<id>.json                one external-extension file each
 *
 * Usage:
 *   node tools/chromium/service-defaults.mjs            # validate
 *   node tools/chromium/service-defaults.mjs --out DIR  # validate and write
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { REPO_ROOT, loadConfig } from './lib/config.mjs';

export const SERVICE_DEFAULTS_PATH = path.join(
  REPO_ROOT,
  'config',
  'service_defaults.json',
);

export const POLICY_LEVELS = ['mandatory', 'recommended'];

const POLICY_NAME_RE = /^[A-Z][A-Za-z0-9]*$/;
const DEFINITION_RE = /^[A-Za-z0-9]+\/[A-Z][A-Za-z0-9]*\.yaml$/;
/** Chromium extension ids are 32 characters from a to p. */
const EXTENSION_ID_RE = /^[a-p]{32}$/;

export function loadServiceDefaults(file = SERVICE_DEFAULTS_PATH) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function isPolicyValue(value) {
  return typeof value === 'boolean' || Number.isInteger(value);
}

/**
 * Check the decisions file.
 *
 * @returns {string[]} problems; empty when the file is usable
 */
export function validateServiceDefaults(defaults, { pinnedRevision } = {}) {
  const problems = [];
  if (defaults.schemaVersion !== 1) {
    problems.push(`schemaVersion ${defaults.schemaVersion} is not supported`);
  }
  if (
    pinnedRevision !== undefined &&
    defaults.chromiumRevision !== pinnedRevision
  ) {
    problems.push(
      `policy names were checked at ${defaults.chromiumRevision}, but the pin is ${pinnedRevision}; check them again at the new revision, then update chromiumRevision`,
    );
  }

  const seenPolicies = new Set();
  for (const policy of defaults.policies ?? []) {
    const label = `policy ${policy.name}`;
    if (!POLICY_NAME_RE.test(policy.name ?? '')) {
      problems.push(`${label}: not a Chromium policy name`);
      continue;
    }
    if (seenPolicies.has(policy.name)) {
      problems.push(`${label}: listed twice`);
    }
    seenPolicies.add(policy.name);
    if (!isPolicyValue(policy.value)) {
      problems.push(`${label}: value must be a boolean or an integer`);
    }
    if (!POLICY_LEVELS.includes(policy.level)) {
      problems.push(`${label}: level must be mandatory or recommended`);
    }
    if (
      !DEFINITION_RE.test(policy.definition ?? '') ||
      !policy.definition.endsWith(`/${policy.name}.yaml`)
    ) {
      problems.push(
        `${label}: definition must be the path of ${policy.name}.yaml under policy_definitions`,
      );
    }
    if (typeof policy.reason !== 'string' || policy.reason.trim() === '') {
      problems.push(`${label}: needs a reason`);
    }
  }

  const seenExtensions = new Set();
  for (const extension of defaults.extensions ?? []) {
    const label = `extension ${extension.name ?? extension.id}`;
    if (!EXTENSION_ID_RE.test(extension.id ?? '')) {
      problems.push(`${label}: id is not a Chromium extension id`);
    }
    if (seenExtensions.has(extension.id)) {
      problems.push(`${label}: listed twice`);
    }
    seenExtensions.add(extension.id);
    if (!/^https:\/\//.test(extension.updateUrl ?? '')) {
      problems.push(`${label}: updateUrl must be an https address`);
    }
    if (typeof extension.reason !== 'string' || extension.reason.trim() === '') {
      problems.push(`${label}: needs a reason`);
    }
  }
  return problems;
}

/** The policy file for one level, as Chromium reads it: name to value. */
export function renderPolicies(defaults, level) {
  const entries = defaults.policies
    .filter((policy) => policy.level === level)
    .map((policy) => [policy.name, policy.value]);
  return Object.fromEntries(entries);
}

/** The external-extension file Chromium reads for one extension. */
export function renderExternalExtension(extension) {
  return { external_update_url: extension.updateUrl };
}

/** Every file a package ships, as relative path and JSON text. */
export function renderFiles(defaults) {
  const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
  const files = [
    {
      path: 'policies/managed/aurelia.json',
      text: json(renderPolicies(defaults, 'mandatory')),
    },
    {
      path: 'policies/recommended/aurelia.json',
      text: json(renderPolicies(defaults, 'recommended')),
    },
  ];
  for (const extension of defaults.extensions) {
    files.push({
      path: `extensions/${extension.id}.json`,
      text: json(renderExternalExtension(extension)),
    });
  }
  return files;
}

export function writeFiles(defaults, directory) {
  const written = [];
  for (const file of renderFiles(defaults)) {
    const target = path.join(directory, file.path);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, file.text);
    written.push(target);
  }
  return written;
}

function main(argv) {
  const defaults = loadServiceDefaults();
  const problems = validateServiceDefaults(defaults, {
    pinnedRevision: loadConfig().chromium.revision,
  });
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    return 1;
  }
  console.log(
    `service defaults: ${defaults.policies.length} policies, ${defaults.extensions.length} extensions`,
  );
  const outIndex = argv.indexOf('--out');
  if (outIndex !== -1) {
    const directory = argv[outIndex + 1];
    if (directory === undefined) {
      console.error('--out needs a directory');
      return 1;
    }
    for (const file of writeFiles(defaults, directory)) console.log(file);
  }
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
