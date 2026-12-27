/**
 * Helium's name substitution writes every string file it changes with an XML
 * declaration. The onboarding page's strings have none, and the script that
 * reads them fails on one, so the renaming step must take it off again.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from '../../tools/chromium/lib/config.mjs';

const SCRIPT = path.join(REPO_ROOT, 'tools/ci/aurelia-rebrand.py');

const CHECK = `
import importlib.util, sys, tempfile
from pathlib import Path
spec = importlib.util.spec_from_file_location('rebrand', sys.argv[1])
rebrand = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rebrand)
root = Path(tempfile.mkdtemp())
(root / 'out').mkdir()
plain = root / 'onboarding.grdp'
plain.write_text('<grit-part>\\n</grit-part>\\n')
declared = root / 'strings.grd'
declared.write_text('<?xml version="1.0"?>\\n<grit/>\\n')
(root / 'out' / 'built.grdp').write_text('<grit-part/>')
found = rebrand.undeclared_string_files(root)
assert found == [plain], found
added = "<?xml version='1.0' encoding='utf-8'?>\\n"
plain.write_text(added + plain.read_text())
declared.write_text(added + '<grit/>\\n')
assert rebrand.drop_added_declarations(found) == 1
assert plain.read_text() == '<grit-part>\\n</grit-part>\\n', plain.read_text()
assert declared.read_text().startswith('<?xml'), declared.read_text()
print('ok')
`;

describe('string files after the second name substitution', () => {
  it('keeps a file without an XML declaration without one', () => {
    const output = execFileSync('python3', ['-B', '-c', CHECK, SCRIPT], {
      encoding: 'utf8',
    });
    expect(output.trim()).toBe('ok');
  });
});
