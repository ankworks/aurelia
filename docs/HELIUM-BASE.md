# Building on Helium

Aurelia takes its browser features and interface from
[Helium](https://github.com/imputnet/helium): the patches are copied, unchanged,
into `chromium/upstream/helium/`. `config/upstream_helium.json` records the
exact commit; `tools/chromium/upstream-helium.mjs` checks the copy against that
record and can fetch it again.

**Status: built once for Linux, as Helium.** Run 51759256532 built the vendored
patches on a 16-core runner in 1 h 25 min and the browser started. That build
predates the renaming below; no build with the Aurelia name has been made.

## What is vendored

| Item             | Value                                                                       |
| ---------------- | --------------------------------------------------------------------------- |
| Helium commit    | `888f0fb4ee5efa66b3f23230bbbf751682162281` (2026-10-12)                     |
| Targets Chromium | 155.0.8059.39 (Aurelia pins 155.0.8059.40, the same build)                  |
| Patches          | 346, applied in the order of `patches/series`                               |
| Also copied      | GN flags, dependency lists, Helium's apply scripts (`utils/`) and resources |
| Not copied       | `i18n/` (6 MB of translations), `devutils/`                                 |

The commit is older than Helium's current one on purpose: current Helium
targets Chromium 159, and its patches are written for that tree.

## What was checked

The 346 patches were applied in order, with `patch -p1`, to the files they
touch as fetched from the pinned Chromium revision:

- 333 applied with no rejected hunk.
- 13 could not be checked: each touches a file that lives in a separate
  repository Chromium pulls in (`third_party/devtools-frontend`,
  `third_party/boringssl`, `third_party/search_engines_data`, and others), which
  was not fetched. Their other files applied.

This shows the patches fit the pinned source. It does not show the result
compiles or runs.

## What Helium brings

- uBlock Origin built into the browser as a component, with Manifest V2 kept
  (`ungoogled-chromium/extensions-manifestv2.patch`, `helium/core/ublock-*`).
- Services switched off by changing defaults in the source, with switches in
  Settings, so the browser does not report itself as managed by an organisation.
- Helium's interface patches (`helium/ui/`) and settings pages
  (`helium/settings/`).
- No Safe Browsing, no Google sign-in, no local-network discovery, no field
  trials, no reporting (`flags.gn`).

## Building on GitHub Actions

`chromium-helium-linux.yml` (started by hand) builds the vendored patches for
Linux x64 on a standard GitHub-hosted runner (4 cores, 16 GB). One job cannot
finish a Chromium build in 6 hours on that machine, so the build is a chain of
up to eight jobs: each restores the build tree from an artifact, compiles for
4.5 hours and saves the tree for the next. The platform scripts are Helium's
own (`helium-linux`, at the commit in `config/upstream_helium.json`).

The `runner` input can instead pick a 16-core machine from Blacksmith, a
third-party runner service installed on the organisation, which has a monthly
free allowance. That is an exception to the rule that Chromium is compiled only
on GitHub-hosted runners, made by the owner for speed.

Not verified: a run on the standard runner has not finished. Known risks are runner disk space
while the build tree is restored, and memory at the final link.

Why this should work: ungoogled-chromium builds Chromium 159 for Windows this
way on free `windows-2022` runners, in six chained jobs over about 32 hours
([run 50365783134](https://github.com/ungoogled-software/ungoogled-chromium-windows/actions/runs/50365783134)).
Helium itself builds on paid 64-core runners and keeps a ten-job chain for
free ones.

Differences from a Helium release build, to fit the runner: no official build
(no link-time optimisation, no profile), no debug symbols.

## Before any build is given to a user

`tools/ci/aurelia-rebrand.py` runs on the patched source before the build files
are generated. It has been run on the lines Helium's patches add, not yet in a
build.

1. **Helium's servers: done in source.** The addresses
   `services.helium.imput.net`, `updates.helium.computer` and
   `crash.helium.computer` are replaced by addresses that cannot be reached, and
   the switch that lets the browser use such services starts off. The script
   fails if either Helium domain is left in a file Helium's patches touch.
   Effect to check in a build: installing extensions and updating uBlock
   Origin's filter lists with the switch off.
2. **Name: done for what the user reads.** The product name in the string
   files, `BRANDING`, the flag descriptions and the crash client becomes
   Aurelia; Helium's copyright lines stay. The browser's own pages are
   `aurelia://`. On Linux the profile directory is `aurelia`, the desktop file
   `aurelia.desktop`, and the package details name Aurelia and this
   repository. The logo and
   application icons come from `chromium/branding/`. Still Helium's: the small
   favicons of the internal pages, the names of the built
   files other than the launcher (`helium_crashpad_handler`, and the process
   and window class names tied to the binary name), and identifiers in the
   source. An existing Helium profile is not picked up.
3. **Aurelia's own patch.** `chromium/patches/0001` still applies on top, but
   five of its files are also changed by Helium and two hunks only apply with
   fuzz, which `git apply` refuses. It has to be regenerated on the Helium
   base.
4. **Policy file.** `config/service_defaults.json` (policies and Web Store
   extensions) overlaps with what Helium does in source. Once the Helium base
   builds, the policy file should shrink to what Helium does not cover.
5. **Safe Browsing.** Helium removes it. The owner had not decided on it; with
   this base it is off.

## Licence

Helium is GPL-3.0; the ungoogled-chromium patches it carries are BSD-3-Clause.
Both licence texts are in the vendored directory. Because a browser built with
these patches must be distributed under GPL-3.0, Aurelia's own code moved from
MPL-2.0 to GPL-3.0-only in the same change.

## Moving to another Helium commit

Change `commit` in `config/upstream_helium.json`, run
`node tools/chromium/upstream-helium.mjs --fetch`, then record the new
`chromiumVersion`, `patchCount` and `treeSha256` (`--digest` prints it). The
check refuses a commit made for a Chromium build other than the pinned one.

## Windows build and installer

`chromium-windows.yml` (started by hand) builds Windows x64 as a chain of up to
ten jobs, using the platform scripts of `helium-windows` at the commit in
`config/upstream_helium.json`. It packages an NSIS installer, Chromium's
`mini_installer` and a portable zip, under the Aurelia name. The installers are
not code-signed, so Windows will warn before running them.

`helium-windows` at that commit was built with a Helium commit six commits
older than the vendored one. In between, Helium rewrote its source checkout
(`utils/clone.py`), and the Windows build steps depend on the older one: it
fetches the Linux dependencies the pruning list names and runs no gclient
hooks. The build therefore takes `utils/clone.py`, `utils/depot_tools.patch`
and `utils/gsutil.patch` from the commit `helium-windows` pins, and stops if
any other file under `utils/` differs. Patches, flags, lists and translations
stay at the vendored commit.

Not verified: no run has got past preparing the source. Two runs failed there,
on line endings and on the checkout above.
