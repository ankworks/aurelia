#!/usr/bin/env python3
"""Turn a patched Helium source tree into an Aurelia one.

Runs after Helium's patches, name substitution and translations have been
applied to the Chromium tree, and before the build files are generated:

  1. names     the product name shown to the user becomes Aurelia
  2. services  nothing in the browser points at Helium's servers, and the
               switch that lets the browser use such services starts off
  3. addresses the browser's own pages are aurelia://, and on Linux the
               profile directory and desktop file are named aurelia

Every edit is counted. If an expected line is not found the script fails, so a
change upstream cannot silently leave Helium's name or servers in a build.

Not done here: the page favicons, the names of the built files, and identifiers in the
source. See docs/HELIUM-BASE.md.
"""
import argparse
import os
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
    (r'(\\b)helium://', r'\\1aurelia://'),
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
# The scheme of the browser's own pages. The omnibox edit swaps the six
# letters of "chrome", so the new word may have any length.
SCHEME_EDITS = [
    ('kHeliumUIScheme[] = "helium"', 'kHeliumUIScheme[] = "aurelia"', 2),
    ('replace(0, 6, u"helium")', 'replace(0, 6, u"aurelia")', 1),
    ("protocol === 'helium:'", "protocol === 'aurelia:'", 1),
    ("createTextNode('helium://')", "createTextNode('aurelia://')", 1),
]

# Names the Linux platform patches give the profile directory and desktop file.
LINUX_EDITS = [
    ('data_dir_basename = "net.imput.helium"', 'data_dir_basename = "aurelia"',
     1),
    ('return "helium.desktop"', 'return "aurelia.desktop"', 1),
    ('kBrowserDisplayName[] = "helium"', 'kBrowserDisplayName[] = "aurelia"',
     1),
    ('#define PRODUCT_STRING "Helium"', '#define PRODUCT_STRING "Aurelia"', 1),
    # Package details read by the Linux installer scripts.
    ('PACKAGE="helium"', 'PACKAGE="aurelia"', 1),
    ('MENUNAME="Helium"', 'MENUNAME="Aurelia"', 1),
    ('MAINTNAME="imput"', 'MAINTNAME="ankworks"', 1),
    ('RDN="net.imput.helium"', 'RDN="bond.ankworks.aurelia"', 1),
    ('DEVELOPER_NAME="The Helium Authors"',
     'DEVELOPER_NAME="The Aurelia Authors"', 1),
    ('https://helium.computer', 'https://github.com/ankworks/aurelia', 2),
    ('https://github.com/imputnet/helium-linux/issues',
     'https://github.com/ankworks/aurelia/issues', 1),
    ('MAINTMAIL="helium@imput.net"',
     'MAINTMAIL="365034989+rogeliobechtelar@users.noreply.github.com"', 1),
]

# Names the Windows platform patches give the installer, registry and AppID.
# Internal archive names (helium.7z, Helium-bin) stay aligned with setup.exe.
WINDOWS_EDITS = [
    ('kCompanyPathName[] = L"imput"', 'kCompanyPathName[] = L"ankworks"', 1),
    ('kProductPathName[] = L"Helium"', 'kProductPathName[] = L"Aurelia"', 1),
    ('kSafeBrowsingName[] = "helium"', 'kSafeBrowsingName[] = "aurelia"', 1),
    ('.base_app_name = L"Helium"', '.base_app_name = L"Aurelia"', 1),
    ('.base_app_id = L"Helium"', '.base_app_id = L"Aurelia"', 1),
    ('.browser_prog_id_prefix = L"HeliumHTM"',
     '.browser_prog_id_prefix = L"AureliaHTM"', 1),
    ('L"Helium HTML Document"', 'L"Aurelia HTML Document"', 1),
    ('.direct_launch_url_scheme = "helium"',
     '.direct_launch_url_scheme = "aurelia"', 1),
    ('.pdf_prog_id_prefix = L"HeliumPDF"',
     '.pdf_prog_id_prefix = L"AureliaPDF"', 1),
    ('L"Helium PDF Document"', 'L"Aurelia PDF Document"', 1),
    (r'L"SOFTWARE\\Policies\\Helium"', r'L"SOFTWARE\\Policies\\Aurelia"', 1),
    (r"'SOFTWARE\\\\Policies\\\\Helium'", r"'SOFTWARE\\\\Policies\\\\Aurelia'", 1),
    (r"'Software\\Policies\\Helium'", r"'Software\\Policies\\Aurelia'", 1),
    (r"'Software\\Policies\\Helium\\Recommended'",
     r"'Software\\Policies\\Aurelia\\Recommended'", 1),
    ("'app_name': 'Helium'", "'app_name': 'Aurelia'", 1),
    ("'chromium': 'Helium'", "'chromium': 'Aurelia'", 1),
    ("'chromium_recommended': 'Helium - {doc_recommended}'",
     "'chromium_recommended': 'Aurelia - {doc_recommended}'", 1),
]

WINDOWS_ICO_TARGETS = (
    'chrome/app/theme/chromium/win/chromium.ico',
    'chrome/app/theme/chromium/win/chromium_doc.ico',
    'chrome/app/theme/chromium/win/chromium_pdf.ico',
)

FORBIDDEN = ('helium.computer', 'helium.imput.net')

# Files outside the string files where Helium's name reaches the user.
NAME_FILES = [
    'chrome/app/theme/chromium/BRANDING',
    'chrome/app/chrome_crash_reporter_client.cc',
    'chrome/browser/helium_flag_entries.h',
]
NAME_SUFFIXES = ('.html', '.ts', '.js')


def patched_files(root, found=None):
    """Paths in the Chromium tree that the patches under root change."""
    found = [] if found is None else found
    patches = root / 'patches'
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
            path.write_text(text, encoding='utf-8', newline='\n')
            total += count
    return total


def apply_edits(src, files, edits):
    counts = [0] * len(edits)
    for name in files:
        path = src / name
        if not path.is_file():
            continue
        try:
            text = original = path.read_text(encoding='utf-8')
        except UnicodeDecodeError:
            continue
        for index, (old, new, _) in enumerate(edits):
            counts[index] += text.count(old)
            text = text.replace(old, new)
        if text != original:
            path.write_text(text, encoding='utf-8', newline='\n')
        for word in FORBIDDEN:
            if word in text:
                sys.exit(f'{name} still names {word}')
    for (old, _, least), count in zip(edits, counts):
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
    path.write_text(text, encoding='utf-8', newline='\n')
    path = utils / 'name_substitution.py'
    text = path.read_text(encoding='utf-8')
    if text.count('\n    replacement_sanity()\n') != 1:
        sys.exit('name_substitution.py: sanity call not found')
    path.write_text(text.replace('\n    replacement_sanity()\n', '\n'),
                    encoding='utf-8', newline='\n')
    return utils


DECLARATION = re.compile(r'\A\ufeff?\s*<\?xml[^>]*\?>\s*')


def undeclared_string_files(src):
    """String files (.grd, .grdp) that do not start with an XML declaration."""
    found = []
    for root, dirs, names in os.walk(src):
        if Path(root) == Path(src) and 'out' in dirs:
            dirs.remove('out')
        for name in names:
            if not name.endswith(('.grd', '.grdp')):
                continue
            path = Path(root) / name
            with open(path, encoding='utf-8', errors='replace') as file:
                if not DECLARATION.match(file.read(200)):
                    found.append(path)
    return found


def drop_added_declarations(paths):
    """Removes the XML declaration the name substitution put on these files.

    Helium's substitution writes every file it changes with a declaration. The
    onboarding page's strings have none, and the script that reads them
    (generate-i18n.mts) expects <grit-part> first and fails otherwise.
    """
    count = 0
    for path in paths:
        text = path.read_text(encoding='utf-8')
        stripped = DECLARATION.sub('', text, count=1)
        if stripped != text:
            path.write_text(stripped, encoding='utf-8', newline='\n')
            count += 1
    return count


def rename_strings(src, helium):
    undeclared = undeclared_string_files(src)
    with tempfile.TemporaryDirectory() as tmp:
        utils = patched_utils(helium, Path(tmp))
        subprocess.run([
            sys.executable,
            str(utils / 'name_substitution.py'), '--sub', '-t',
            str(src)
        ],
                       check=True,
                       stdout=subprocess.DEVNULL)
    count = drop_added_declarations(undeclared)
    print(f'aurelia-rebrand: {count} string files kept without a declaration')


def replace_icons(src, helium, branding):
    """Puts Aurelia's logo wherever Helium's resource list put Helium's."""
    listing = helium / 'resources' / 'helium_resources.txt'
    count = 0
    for line in listing.read_text(encoding='utf-8').splitlines():
        parts = line.split('#')[0].split()
        if len(parts) != 2:
            continue
        source, target = parts
        for prefix, folder in (('branding/', ''),
                               ('generated/product_icon/', 'product_icon/')):
            if not source.startswith(prefix):
                continue
            own = branding / (folder + source[len(prefix):])
            if not own.is_file():
                sys.exit(f'no Aurelia file for {source}')
            (src / target).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(own, src / target)
            count += 1
    ico = branding / 'app.ico'
    if ico.is_file():
        for target in WINDOWS_ICO_TARGETS:
            dest = src / target
            if dest.parent.is_dir() or dest.is_file():
                shutil.copyfile(ico, dest)
                count += 1
    if count < 20:
        sys.exit(f'expected at least 20 logo files, replaced {count}')
    return count


# Files are written with newline='\\n': on Windows, text mode would turn every
# edited source file into CRLF.
def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--src', type=Path, required=True)
    parser.add_argument('--helium', type=Path, required=True)
    parser.add_argument('--platform', type=Path,
                        help='platform repository whose patches were applied')
    parser.add_argument('--branding', type=Path,
                        help="folder with Aurelia's logo files")
    parser.add_argument('--skip-strings', action='store_true')
    args = parser.parse_args()

    files = patched_files(args.helium)
    edits = SERVICE_EDITS + SCHEME_EDITS
    if args.platform:
        platform_files = patched_files(args.platform)
        files = files + [f for f in platform_files if f not in files]
        if 'chrome/install_static/chromium_install_modes.h' in platform_files:
            edits = edits + WINDOWS_EDITS
        else:
            edits = edits + LINUX_EDITS
    counts = apply_edits(args.src, files, edits)
    names = NAME_FILES + [f for f in files if f.endswith(NAME_SUFFIXES)]
    renamed = rename_in_files(args.src, names)
    if renamed < 6:
        sys.exit(f'expected the name in at least 6 places, found {renamed}')
    if args.branding:
        from render_logo import render
        with tempfile.TemporaryDirectory() as drawn:
            render(args.branding, Path(drawn))
            icons = replace_icons(args.src, args.helium, Path(drawn))
        print(f'aurelia-rebrand: {icons} logo files')
    if not args.skip_strings:
        rename_strings(args.src, args.helium)
    print(f'aurelia-rebrand: edits {counts}, name edits {renamed}')


if __name__ == '__main__':
    main()
