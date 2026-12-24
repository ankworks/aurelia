# Service defaults

Aurelia switches off a set of Chromium services and installs two extensions.
The decisions live in `config/service_defaults.json`;
`tools/chromium/service-defaults.mjs` checks that file and renders the files a
package ships.

**Status: not applied to any build.** The rendered files have not been loaded
by a browser. Nothing here is measured: no memory figure, no traffic capture.

## How it works

Chromium reads policy files at startup. A mandatory policy cannot be changed
by the user; a recommended policy sets a default the user can change. Chromium
decides which policies accept the recommended level, so a decision that should
stay reversible is recommended only where Chromium allows it.

```sh
node tools/chromium/service-defaults.mjs --out <directory>
```

| Rendered file                       | Linux location for a Chromium build   |
| ----------------------------------- | ------------------------------------- |
| `policies/managed/aurelia.json`     | `/etc/chromium/policies/managed/`     |
| `policies/recommended/aurelia.json` | `/etc/chromium/policies/recommended/` |
| `extensions/<id>.json`              | `/usr/share/chromium/extensions/`     |

On Windows the same values go under the registry key
`HKLM\Software\Policies\Chromium`, and each extension under
`HKLM\Software\Chromium\Extensions\<id>`. The tool does not write the registry.

## What is switched off

| Service                                   | Policy                                                                        | The user can turn it back on |
| ----------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------- |
| Usage and crash reporting to Google       | `MetricsReportingEnabled`                                                     | No                           |
| Sending visited addresses to Google       | `UrlKeyedAnonymizedDataCollectionEnabled`                                     | No                           |
| AI features (Gemini, AI Mode, generative) | `GenAiDefaultSettings`, `GeminiSettings`, `AIModeSettings`                    | No                           |
| Google sign-in and sync                   | `BrowserSignin`, `SyncDisabled`                                               | No                           |
| Casting and device discovery              | `EnableMediaRouter`                                                           | No                           |
| Spellcheck                                | `SpellcheckEnabled`                                                           | No                           |
| History grouped by topic                  | `HistoryClustersVisible`                                                      | No                           |
| Promotions, surveys, default-browser nag  | `PromotionsEnabled`, `FeedbackSurveysEnabled`, `DefaultBrowserSettingEnabled` | No                           |
| Page translation by Google                | `TranslateEnabled`                                                            | Yes                          |
| Running after the last window closes      | `BackgroundModeEnabled`                                                       | Yes                          |
| Live Caption                              | `LiveCaptionEnabled`                                                          | Yes                          |
| Built-in password manager                 | `PasswordManagerEnabled`                                                      | Yes                          |

## Installed extensions

| Extension                  | Why                                    |
| -------------------------- | -------------------------------------- |
| uBlock Origin Lite         | Content blocker                        |
| Bitwarden Password Manager | Replaces the built-in password manager |

Both install from, and update through, the Chrome Web Store
(`clients2.google.com`). That is a connection to Google at first start and at
each update check; see row 9 in
[NETWORK-CONNECTIONS.md](NETWORK-CONNECTIONS.md). The user can remove either
extension.

uBlock Origin Lite, not uBlock Origin: the original is a Manifest V2 extension,
and the policy that kept Manifest V2 running
(`ExtensionManifestV2Availability`) is supported only through Chromium 138.
Whether the pinned revision can still load a Manifest V2 extension by other
means has not been checked.

## Known consequences

- With a mandatory policy present, Chromium tells the user the browser is
  managed by an organisation. Removing that message needs a source patch that
  changes the defaults instead of using policy.
- Spellcheck cannot be made a reversible default through policy.
- `EnableMediaRouter` stops casting, but the discovery code stays in the
  binary.

## Decided but not done

`config/service_defaults.json` lists these under `pending`, each with what
blocks it: removing local-network discovery from the binary, Privacy Sandbox,
stripping unused resources, and confirming that no update or RLZ ping exists.

## When the Chromium pin moves

The tool refuses to run when `chromiumRevision` differs from the pin. Check
each policy at the new revision under
`components/policy/resources/templates/policy_definitions`: it must exist, not
be deprecated, and still be supported on desktop. Then update
`chromiumRevision` and `verifiedAt`.
