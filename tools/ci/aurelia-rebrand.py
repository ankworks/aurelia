#!/usr/bin/env python3
"""Turn a patched Helium source tree into an Aurelia one.

Runs after Helium's patches, name substitution and translations have been
applied to the Chromium tree, and before the build files are generated:

  1. names     the product name shown to the user becomes Aurelia
  2. services  nothing in the browser points at Helium's servers, and the
               switch that lets the browser use such services starts off

Every edit is counted. If an expected line is not found the script fails, so a
change upstream cannot silently leave Helium's name or servers in a build.

Not done here: icons, the helium:// address scheme, the profile directory name
and identifiers in the source. See docs/HELIUM-BASE.md.
"""
import argparse
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

NAME = 'Aurelia'
WORD = re.compile(r'(?<![\w.:/-])Helium(?![\w/])')
KEEP = ('Authors', 'Copyright')

# Replaces the list of regexes in Helium's name_substitution_utils.py, so that
# its second run rewrites Helium to Aurelia in the string files and keeps the
# translations attached to the rewritten strings.
REGEXES = '''REPLACEMENT_REGEXES_STR = [
    (r'Helium( Authors)', r'Helium_unreplace\\1'),
    (r'(?<![\\w.:/-])Helium(?![\\w/])', r'%s'),
    (r'_unreplace', r''),
]
''' % NAME

DISABLED_ORIGIN = 'https://helium-services-are-disabled.qjz9zk'

# (text to find, replacement, least number of times it must be found)
SERVICE_EDITS = [
    ('RegisterBooleanPref(prefs::kHeliumServicesEnabled, true)',
     'RegisterBooleanPref(prefs::kHeliumServicesEnabled, false)', 1),
    ('https://services.helium.imput.net', DISABLED_ORIGIN, 2),
    ('https://updates.helium.computer/', 'https://updates.aurelia.invalid/', 1),
    ('https://crash.helium.computer/crash',
     'https://crash.aurelia.invalid/crash', 1),
    ('set_ping_enabled_domain("helium.computer")',
     'set_ping_enabled_domain("aurelia.invalid")', 1),
]
FORBIDDEN = ('helium.computer', 'helium.imput.net')

# Files outside the string files where Helium's name reaches the user.
NAME_FILES = [
    'chrome/app/theme/chromium/BRANDING',
    'chrome/app/chrome_crash_reporter_client.cc',
    'chrome/browser/helium_flag_entries.h',
]
NAME_SUFFIXES = ('.html', '.ts', '.js')


def patched_files(helium):
    """Paths in the Chromium tree that Helium's patches create or change."""
    found = []
    patches = helium / 'patches'
    for line in (patches / 'series').read_text(encoding='utf-8').splitlines():
        line = line.split('#')[0].strip()
        if not line:
            continue
        text = (patches / line).read_text(encoding='utf-8', errors='replace')
        for match in re.finditer(r'^\+\+\+ b/(\S+)', text, re.M):
            if match.group(1) not in found:
                found.append(match.group(1))
    return found


def rename_words(text):
    """Replaces the product name, except where it names Helium's authors."""
    count = 0
    lines = text.split('\n')
    for index, line in enumerate(lines):
        if any(word in line for word in KEEP):
            continue
        lines[index], hits = WORD.subn(NAME, line)
        count += hits
    return '\n'.join(lines), count


def rename_in_files(src, files):
    total = 0
    for name in files:
        path = src / name
        if not path.is_file():
            continue
        text = path.read_text(encoding='utf-8')
        if name.endswith('BRANDING'):
            text = text.replace('COMPANY_FULLNAME=The Helium Authors',
                                'COMPANY_FULLNAME=The Aurelia Authors')
            text = text.replace('COMPANY_SHORTNAME=The Helium Authors',
                                'COMPANY_SHORTNAME=The Aurelia Authors')
        text, count = rename_words(text)
        if count:
            path.write_text(text, encoding='utf-8')
            total += count
    return total


def disable_services(src, files):
    counts = [0] * len(SERVICE_EDITS)
    for name in files:
        path = src / name
        if not path.is_file():
            continue
        try:
            text = original = path.read_text(encoding='utf-8')
        except UnicodeDecodeError:
            continue
        for index, (old, new, _) in enumerate(SERVICE_EDITS):
            counts[index] += text.count(old)
            text = text.replace(old, new)
        if text != original:
            path.write_text(text, encoding='utf-8')
        for word in FORBIDDEN:
            if word in text:
                sys.exit(f'{name} still names {word}')
    for (old, _, least), count in zip(SERVICE_EDITS, counts):
        if count < least:
            sys.exit(f'expected {least} of {old!r}, found {count}')
    return counts


def patched_utils(helium, dest):
    """Copies Helium's utils and points its name substitution at Aurelia."""
    utils = dest / 'utils'
    shutil.copytree(helium / 'utils', utils)
    path = utils / 'name_substitution_utils.py'
    text, count = re.subn(r'REPLACEMENT_REGEXES_STR = \[.*?\n\]\n',
                          lambda _: REGEXES, path.read_text(encoding='utf-8'),
                          count=1, flags=re.S)
    if count != 1:
        sys.exit('name_substitution_utils.py: regex list not found')
    path.write_text(text, encoding='utf-8')
    path = utils / 'name_substitution.py'
    text = path.read_text(encoding='utf-8')
    if text.count('\n    replacement_sanity()\n') != 1:
        sys.exit('name_substitution.py: sanity call not found')
    path.write_text(text.replace('\n    replacement_sanity()\n', '\n'),
                    encoding='utf-8')
    return utils


def rename_strings(src, helium):
    with tempfile.TemporaryDirectory() as tmp:
        utils = patched_utils(helium, Path(tmp))
        subprocess.run([
            sys.executable,
            str(utils / 'name_substitution.py'), '--sub', '-t',
            str(src)
        ],
                       check=True,
                       stdout=subprocess.DEVNULL)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--src', type=Path, required=True)
    parser.add_argument('--helium', type=Path, required=True)
    parser.add_argument('--skip-strings', action='store_true')
    args = parser.parse_args()

    files = patched_files(args.helium)
    counts = disable_services(args.src, files)
    names = NAME_FILES + [f for f in files if f.endswith(NAME_SUFFIXES)]
    renamed = rename_in_files(args.src, names)
    if renamed < 6:
        sys.exit(f'expected the name in at least 6 places, found {renamed}')
    if not args.skip_strings:
        rename_strings(args.src, args.helium)
    print(f'aurelia-rebrand: service edits {counts}, name edits {renamed}')


if __name__ == '__main__':
    main()
