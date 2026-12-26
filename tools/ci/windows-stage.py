#!/usr/bin/env python3
"""One step of the staged Windows x64 build on GitHub Actions.

Reuses the pinned Windows platform scripts recorded in
config/upstream_helium.json, verifies the patches against the vendored copy,
renames the browser and installer to Aurelia, and packages:
  - a custom NSIS GUI installer (.exe)
  - Chromium's mini_installer (.exe)
  - a portable archive (.zip)

Usage: python tools/ci/windows-stage.py <winsdk|fetch|prepare|build|final|export|import|package>
"""
import argparse
import ctypes
import filecmp
import hashlib
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from contextlib import chdir
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
CONFIG_PATH = REPO_ROOT / 'config' / 'upstream_helium.json'
CACHE_ARCHIVE = REPO_ROOT / 'win-build-cache.7z'
DIST_DIR = REPO_ROOT / 'aurelia-win-dist'
DEFAULT_BUILD_SECONDS = 16200

NSI_EDITS = [
    ('!define PRODUCT_NAME "Helium"', '!define PRODUCT_NAME "Aurelia"'),
    ('!define PRODUCT_PUBLISHER "imput"', '!define PRODUCT_PUBLISHER "ankworks"'),
    ('!define PRODUCT_COMPANY_PATH "imput"',
     '!define PRODUCT_COMPANY_PATH "ankworks"'),
    ('!define PRODUCT_GUID "{FB68A146-637A-48C2-A0C4-1565DE45FEBD}"',
     '!define PRODUCT_GUID "{E4A7C91B-8D32-4F6A-9B15-3C82A0E57D41}"'),
    ('VIAddVersionKey "LegalCopyright" "Copyright The Helium Authors"',
     'VIAddVersionKey "LegalCopyright" "Copyright The Aurelia Authors and The Helium Authors"'),
    ('$TEMP\\helium_install', '$TEMP\\aurelia_install'),
]


def load_config():
    return json.loads(CONFIG_PATH.read_text(encoding='utf-8'))


def work_dir():
    override = os.environ.get('AURELIA_WIN_WORK')
    if override:
        return Path(override)
    if os.name == 'nt':
        # Every job of the chain must pick the same drive: the build tree
        # holds absolute paths. Capacity is fixed per runner type, free space
        # is not.
        big = Path('D:/')
        if big.exists() and shutil.disk_usage(big).total >= 100 * 1024 ** 3:
            return big / 'aurelia-win'
        return Path('C:/aurelia-win')
    return REPO_ROOT / 'helium-windows'


def run(cmd, **kwargs):
    print('+', ' '.join(map(str, cmd)), flush=True)
    subprocess.run(cmd, check=True, **kwargs)


# The platform scripts were written for the source checkout of the Helium commit
# they pin: every Linux dependency, no gclient hooks, toolchains downloaded by
# the build. Helium changed that checkout afterwards, so these three files come
# from the pinned commit. Everything else stays at the vendored commit.
CHECKOUT_SCRIPTS = ('utils/clone.py', 'utils/depot_tools.patch', 'utils/gsutil.patch')


def restore_checkout_scripts(dest, helium_dir, repository):
    pinned = subprocess.check_output(
        ['git', '-C', str(dest), 'rev-parse', 'HEAD:helium-chromium'], text=True).strip()
    git = ['git', '-C', str(helium_dir)]
    run(git + ['fetch', '--quiet', '--depth', '1', repository, pinned])
    changed = subprocess.check_output(
        git + ['diff', '--name-only', 'HEAD', 'FETCH_HEAD', '--', 'utils'], text=True).split()
    other = sorted(set(changed) - set(CHECKOUT_SCRIPTS))
    if other:
        sys.exit(f'build scripts differ from the platform pin {pinned} '
                 f'in more than the checkout: {other}')
    if changed:
        run(git + ['checkout', '--quiet', 'FETCH_HEAD', '--'] + changed)
    print(f'checkout scripts taken from {pinned}: {changed}', flush=True)


def verify_tree_equal(left, right):
    dcmp = filecmp.dircmp(left, right)
    if dcmp.left_only or dcmp.right_only or dcmp.diff_files or dcmp.funny_files:
        sys.exit(f'vendored copy differs from fetched tree under {left}: '
                 f'left={dcmp.left_only} right={dcmp.right_only} '
                 f'diff={dcmp.diff_files}')
    for sub in dcmp.subdirs.values():
        verify_tree_equal(sub.left, sub.right)


def patch_nsi(nsi_path):
    text = nsi_path.read_text(encoding='utf-8')
    for old, new in NSI_EDITS:
        if old not in text:
            sys.exit(f'{nsi_path.name}: expected {old!r} not found')
        text = text.replace(old, new)
    nsi_path.write_text(text, encoding='utf-8')


def winsdk():
    pf = Path(os.environ.get('ProgramFiles(x86)', r'C:\Program Files (x86)'))
    header = pf / 'Windows Kits' / '10' / 'Include' / '10.0.28000.0' / 'um' / 'Windows.h'
    if header.is_file():
        print(f'Windows SDK 10.0.28000.0 already present at {header}', flush=True)
        return
    tmp = Path(os.environ.get('RUNNER_TEMP', tempfile.gettempdir()))
    tmp.mkdir(parents=True, exist_ok=True)
    installer = tmp / 'winsdksetup.exe'
    print('Downloading Windows SDK 10.0.28000.0...', flush=True)
    urllib.request.urlretrieve('https://go.microsoft.com/fwlink/?linkid=2370315', installer)
    res = subprocess.run([str(installer), '/quiet', '/norestart', '/features', '+'])
    if res.returncode not in (0, 3010):
        sys.exit(f'Windows SDK installation failed: {res.returncode}')


def fetch():
    cfg = load_config()
    win = cfg['windowsPlatform']
    dest = work_dir()
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True, exist_ok=True)

    run(['git', 'init', '--quiet', str(dest)])
    run(['git', '-C', str(dest), 'fetch', '--quiet', '--depth', '1',
         win['repository'], win['commit']])
    run(['git', '-C', str(dest), 'checkout', '--quiet', 'FETCH_HEAD'])

    helium_dir = dest / 'helium-chromium'
    if helium_dir.exists():
        shutil.rmtree(helium_dir)
    helium_dir.mkdir(parents=True, exist_ok=True)
    run(['git', 'init', '--quiet', str(helium_dir)])
    run(['git', '-C', str(helium_dir), 'fetch', '--quiet', '--depth', '1',
         cfg['repository'], cfg['commit']])
    run(['git', '-C', str(helium_dir), 'checkout', '--quiet', 'FETCH_HEAD'])

    vendored = REPO_ROOT / cfg['directory']
    verify_tree_equal(vendored / 'patches', helium_dir / 'patches')
    if (vendored / 'flags.gn').read_bytes() != (helium_dir / 'flags.gn').read_bytes():
        sys.exit('vendored flags.gn differs from fetched commit')
    restore_checkout_scripts(dest, helium_dir, cfg['repository'])

    patch_nsi(dest / 'installer' / 'helium.nsi')
    print(f'fetch ok: {dest}', flush=True)


def _load_module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _vcvars64():
    vswhere = Path(os.environ.get('ProgramFiles(x86)', r'C:\Program Files (x86)')) \
        / 'Microsoft Visual Studio' / 'Installer' / 'vswhere.exe'
    out = subprocess.check_output(
        [str(vswhere), '-products', '*', '-prerelease', '-latest',
         '-property', 'installationPath'],
        text=True,
    ).strip()
    vcvars = Path(out) / 'VC' / 'Auxiliary' / 'Build' / 'vcvars64.bat'
    if not vcvars.is_file():
        sys.exit(f'vcvars64.bat not found at {vcvars}')
    return vcvars


def _run_vc(args, cwd, timeout=None):
    lines = [
        f'call "{_vcvars64()}" >nul',
        'set DEPOT_TOOLS_WIN_TOOLCHAIN=0',
        ' '.join(f'"{a}"' for a in args),
        'exit',
        '',
    ]
    payload = '\n'.join(lines)
    if timeout is None:
        subprocess.run(('cmd.exe', '/k'), input=payload, check=True,
                       encoding='utf-8', cwd=cwd)
        return 0
    with subprocess.Popen(
        ('cmd.exe', '/k'),
        encoding='utf-8',
        stdin=subprocess.PIPE,
        cwd=cwd,
        creationflags=subprocess.CREATE_NEW_PROCESS_GROUP,
    ) as proc:
        proc.stdin.write(payload)
        proc.stdin.close()
        try:
            proc.wait(timeout)
            return proc.returncode
        except subprocess.TimeoutExpired:
            print('Time limit reached; interrupting compile...', flush=True)
            for _ in range(3):
                ctypes.windll.kernel32.GenerateConsoleCtrlEvent(1, proc.pid)
                time.sleep(1)
            try:
                proc.wait(15)
            except subprocess.TimeoutExpired:
                proc.kill()
            return 42


def _pip_tools():
    # Upstream's build action installs these before every stage, on each
    # fresh runner: the checkout, the icons and the build's formatter use them.
    run([sys.executable, '-m', 'pip', 'install', '--quiet',
         'httplib2==0.22.0', 'Pillow', 'clang-format'])


def _install_formatter(src):
    clang_format = shutil.which('clang-format')
    if not clang_format:
        sys.exit('clang-format not found on PATH')
    formatter = src / 'buildtools' / 'win-format' / 'clang-format.exe'
    formatter.parent.mkdir(parents=True, exist_ok=True)
    # Left alone when unchanged, so a later stage does not rebuild what uses it.
    if formatter.is_file() and formatter.read_bytes() == Path(clang_format).read_bytes():
        return
    formatter.unlink(missing_ok=True)
    shutil.copyfile(clang_format, formatter)


def _jobs():
    """Upstream's limit on GitHub-hosted runners: one job per 3 GB of free memory."""
    if os.name != 'nt' or os.environ.get('RUNNER_ENVIRONMENT') != 'github-hosted':
        return []

    class Memory(ctypes.Structure):
        _fields_ = [('length', ctypes.c_ulong), ('load', ctypes.c_ulong),
                    ('total', ctypes.c_ulonglong), ('available', ctypes.c_ulonglong),
                    ('rest', ctypes.c_ulonglong * 5)]

    memory = Memory()
    memory.length = ctypes.sizeof(Memory)
    if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(memory)):
        return []
    jobs = max(1, min(os.cpu_count() or 1, memory.available // (3 * 1024 ** 3)))
    return ['-j', str(jobs)]


def _runner_gn_args(helium_dir, dest):
    raw = (helium_dir / 'flags.gn').read_text(encoding='utf-8') + '\n' + \
          (dest / 'flags.windows.gn').read_text(encoding='utf-8')
    drop = re.compile(
        r'^\s*(is_official_build|chrome_pgo_phase|symbol_level|'
        r'blink_symbol_level|v8_symbol_level|enable_precompiled_headers|'
        r'dcheck_always_on)\s*=.*$',
        re.M,
    )
    cleaned = drop.sub('', raw).strip()
    overrides = '\n'.join([
        'is_official_build=false',
        'chrome_pgo_phase=0',
        'symbol_level=0',
        'blink_symbol_level=0',
        'v8_symbol_level=0',
        # Turning the official build off switches these two on. Upstream builds
        # with neither: precompiled headers fail to compile with this tree
        # (build/precompile.cc: "missing 'export module' declaration"), and
        # debug checks slow the browser down and abort it when one fails.
        'enable_precompiled_headers=false',
        'dcheck_always_on=false',
    ])
    return cleaned + '\n' + overrides + '\n'


def prepare():
    dest = work_dir()
    helium_dir = dest / 'helium-chromium'
    utils_dir = helium_dir / 'utils'
    sys.path.insert(0, str(utils_dir))
    import downloads
    import domain_substitution
    import generate_resources
    import helium_version
    import i18n_apply
    import name_substitution
    import patches
    import prune_binaries
    import replace_resources
    from _common import ExtractorEnum, USE_REGISTRY
    # The path stays: renaming and translating run in worker processes, and on
    # Windows a worker starts from scratch and must import these modules itself.

    src = dest / 'build' / 'src'
    dl_cache = dest / 'build' / 'download_cache'
    src.mkdir(parents=True, exist_ok=True)
    dl_cache.mkdir(parents=True, exist_ok=True)
    for var in ('TMP', 'TEMP'):
        if var in os.environ:
            Path(os.environ[var]).mkdir(parents=True, exist_ok=True)

    extractors = {
        ExtractorEnum.SEVENZIP: shutil.which('7z') or USE_REGISTRY,
        ExtractorEnum.WINRAR: USE_REGISTRY,
    }

    _pip_tools()
    # Called as upstream calls it: from the platform directory, with a relative
    # output path. This clone.py writes the path into a Python config file,
    # where C:\aurelia-win\build would turn "\a" and "\b" into control characters.
    run([sys.executable, str(Path('helium-chromium', 'utils', 'clone.py')),
         '-o', str(Path('build', 'src')), '-p', 'win64'], cwd=dest)

    win_dl = downloads.DownloadInfo([dest / 'downloads.ini'])
    win_components = [c for c in win_dl if c != 'nodejs-linux']
    downloads.retrieve_downloads(win_dl, dl_cache, win_components, True)
    downloads.check_downloads(win_dl, dl_cache, win_components)

    deps = downloads.DownloadInfo([helium_dir / 'deps.ini'])
    downloads.retrieve_downloads(deps, dl_cache, None, True)
    downloads.check_downloads(deps, dl_cache, None)
    downloads.unpack_downloads(deps, dl_cache, None, src, extractors)

    missing = prune_binaries.prune_files(
        src, (helium_dir / 'pruning.list').read_text(encoding='utf-8').splitlines()
    )
    # prune_files reports only entries that are not in the tree, so nothing is
    # left behind. Upstream stopped treating this as an error as well.
    if missing:
        print(f'{len(missing)} pruning entries absent from this tree, '
              f'for example {sorted(missing)[:3]}', flush=True)

    for sub in (
        src / 'third_party' / 'microsoft_dxheaders' / 'src',
        src / 'third_party' / 'devtools-frontend' / 'src' / 'third_party' / 'esbuild',
    ):
        if sub.exists():
            shutil.rmtree(sub)
        sub.mkdir(parents=True, exist_ok=True)
    downloads.unpack_downloads(win_dl, dl_cache, win_components, src, extractors)

    cipd_env = os.environ.copy()
    cipd_env['CIPD_CACHE_DIR'] = str(dl_cache / 'cipd')
    (dl_cache / 'cipd').mkdir(exist_ok=True)
    run([sys.executable, str(utils_dir / 'install_cipd_deps.py'), str(src)],
        env=cipd_env)

    siso_dir = src / 'build' / 'config' / 'siso' / 'backend_config'
    if not (siso_dir / 'backend.star').exists():
        shutil.copyfile(siso_dir / 'google.star', siso_dir / 'backend.star')

    patch_bin = src / 'third_party' / 'git' / 'usr' / 'bin' / 'patch.exe'
    patches.apply_patches(
        patches.generate_patches_from_series(helium_dir / 'patches', resolve=True),
        src, patch_bin_path=patch_bin,
    )
    patches.apply_patches(
        patches.generate_patches_from_series(dest / 'patches', resolve=True),
        src, patch_bin_path=patch_bin,
    )

    _run_vc([sys.executable, 'tools\\rust\\update_rust.py'], cwd=src)
    _run_vc([sys.executable, 'tools\\clang\\scripts\\update.py'], cwd=src)

    domain_substitution.apply_substitution(
        helium_dir / 'domain_regex.list',
        helium_dir / 'domain_substitution.list',
        src, None,
    )
    name_substitution.do_substitution(
        src, tarpath=None, workers=min(32, os.cpu_count() or 4), dry_run=False
    )
    i18n_apply.apply_translations(src)

    parts = helium_version.get_version_parts(helium_dir, dest)
    version_file = src / 'chrome' / 'VERSION'
    helium_version.check_existing_version(version_file)
    with version_file.open('a', encoding='utf-8') as f:
        for k, v in parts.items():
            helium_version.append_version(f, k, v)

    generate_resources.generate_resources(
        dest / 'resources' / 'generate_resources.txt', dest / 'resources'
    )
    replace_resources.copy_resources(
        dest / 'resources' / 'platform_resources.txt', dest / 'resources', src
    )
    generate_resources.generate_resources(
        helium_dir / 'resources' / 'generate_resources.txt', helium_dir / 'resources'
    )
    replace_resources.copy_resources(
        helium_dir / 'resources' / 'helium_resources.txt', helium_dir / 'resources', src
    )

    # Rename to Aurelia, disable upstream servers, install Aurelia icons (.ico + PNG).
    run([
        sys.executable, str(REPO_ROOT / 'tools' / 'ci' / 'aurelia-rebrand.py'),
        '--src', str(src),
        '--helium', str(helium_dir),
        '--platform', str(dest),
        '--branding', str(REPO_ROOT / 'chromium' / 'branding'),
    ])

    run([
        sys.executable, str(src / 'build' / 'config' / 'siso' / 'configure_siso.py'),
        '--rbe_instance=projects/rbe-chrome-untrusted/instances/default_instance',
        '--reapi_address=', '--reapi_instance=', '--reapi_backend_config_path=',
    ])

    _install_formatter(src)

    out_dir = src / 'out' / 'Default'
    out_dir.mkdir(parents=True, exist_ok=True)
    args_text = _runner_gn_args(helium_dir, dest)
    (out_dir / 'args.gn').write_text(args_text, encoding='utf-8')
    print(args_text, flush=True)

    _run_vc(['buildtools\\win\\gn.exe', 'gen', 'out\\Default', '--fail-on-unused-args'],
            cwd=src)


def _write_output(status):
    gh_out = os.environ.get('GITHUB_OUTPUT')
    if gh_out:
        with open(gh_out, 'a', encoding='utf-8') as f:
            f.write(f'status={status}\n')


def compile_stage(final):
    dest = work_dir()
    src = dest / 'build' / 'src'
    out_dir = src / 'out' / 'Default'
    _pip_tools()
    _install_formatter(src)
    os.environ['SISO_PATH'] = str(src / 'third_party' / 'siso' / 'cipd' / 'siso.exe')
    limit = int(os.environ.get('AURELIA_BUILD_SECONDS', str(DEFAULT_BUILD_SECONDS)))
    cmd = [
        sys.executable, 'third_party\\depot_tools\\autoninja.py', *_jobs(),
        '-C', 'out\\Default',
        'chrome', 'chromedriver', 'setup', 'mini_installer',
    ]
    rc = _run_vc(cmd, cwd=src, timeout=limit)
    if rc == 42 and not final:
        _write_output('running')
        return
    if rc == 0 and (out_dir / 'mini_installer.exe').is_file():
        _write_output('completed')
        return
    sys.exit(rc or 1)


def _sevenzip(args, cwd=None):
    # 7-Zip exits with 1 for warnings: the Chromium tree holds a few links whose
    # targets were pruned, and the archive is still complete. 2 and above are
    # errors. Upstream ignores the exit code here altogether.
    cmd = [shutil.which('7z') or '7z'] + args
    print('+', ' '.join(cmd), flush=True)
    code = subprocess.run(cmd, cwd=cwd).returncode
    if code > 1:
        sys.exit(f'7-Zip failed with exit code {code}')
    if code == 1:
        print('7-Zip reported warnings; continuing', flush=True)


def export_cache():
    dest = work_dir()
    dl_cache = dest / 'build' / 'download_cache'
    if dl_cache.exists():
        shutil.rmtree(dl_cache)
    if CACHE_ARCHIVE.exists():
        CACHE_ARCHIVE.unlink()
    _sevenzip(['a', '-t7z', '-mx=1', '-mmt=on', str(CACHE_ARCHIVE), 'build'], cwd=dest)
    if not CACHE_ARCHIVE.is_file():
        sys.exit('7-Zip did not write the build tree archive')
    print(f'exported {CACHE_ARCHIVE} ({CACHE_ARCHIVE.stat().st_size} bytes)', flush=True)


def import_cache():
    dest = work_dir()
    dest.mkdir(parents=True, exist_ok=True)
    _sevenzip(['x', '-y', f'-o{dest}', str(CACHE_ARCHIVE)])
    if not (dest / 'build' / 'src' / 'out' / 'Default' / 'args.gn').is_file():
        sys.exit('the restored build tree has no out/Default/args.gn')
    CACHE_ARCHIVE.unlink(missing_ok=True)
    usage = shutil.disk_usage(dest)
    print(f'disk free at {dest}: {usage.free // (1024 ** 3)} GB', flush=True)


def package():
    dest = work_dir()
    out_dir = dest / 'build' / 'src' / 'out' / 'Default'
    if DIST_DIR.exists():
        shutil.rmtree(DIST_DIR)
    DIST_DIR.mkdir(parents=True, exist_ok=True)

    pkg = _load_module('helium_win_package', dest / 'package.py')
    with chdir(dest):
        installer, mini, portable = pkg.create_packages(out_dir, DIST_DIR, '64bit')

    renamed = []
    for src_path in (installer, mini, portable):
        new_name = src_path.name.replace('helium_', 'aurelia_')
        dst_path = DIST_DIR / new_name
        if src_path != dst_path:
            src_path.rename(dst_path)
        renamed.append(dst_path)

    sums = []
    for item in renamed:
        h = hashlib.sha256()
        with item.open('rb') as f:
            for chunk in iter(lambda: f.read(1 << 20), b''):
                h.update(chunk)
        sums.append(f'{h.hexdigest()}  {item.name}')
    (DIST_DIR / 'SHA256SUMS.txt').write_text('\n'.join(sums) + '\n', encoding='utf-8')
    print('\n'.join(sums), flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        'command',
        choices=('winsdk', 'fetch', 'prepare', 'build', 'final', 'export', 'import', 'package'),
    )
    args = parser.parse_args()
    # Git for Windows on the runners turns line endings into CRLF. That breaks
    # the comparison with the vendored copy, and patches must stay byte-exact.
    # The variables reach every git this script and its helpers start.
    os.environ.update(GIT_CONFIG_COUNT='1', GIT_CONFIG_KEY_0='core.autocrlf',
                      GIT_CONFIG_VALUE_0='false')
    dispatch = {
        'winsdk': winsdk,
        'fetch': fetch,
        'prepare': prepare,
        'build': lambda: compile_stage(False),
        'final': lambda: compile_stage(True),
        'export': export_cache,
        'import': import_cache,
        'package': package,
    }
    dispatch[args.command]()


if __name__ == '__main__':
    main()
