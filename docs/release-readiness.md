# Release boundaries

The supported channel is a source-built macOS alpha, installed manually in the Codex desktop runtime. The source is public under MIT; hook-containing plugins are not eligible for the public plugin directory. Public source availability does not establish a notarized consumer app download.

## Current-source validation

Run `npm ci` and `npm run validate:source`. `npm test` copies current source/tests into a disposable directory and bundles every TypeScript module there before testing. It does not use a previous `dist` directory, install hooks, launch the GUI, or use personal saves. Installer tests use a temporary home, real ZIP/filesystem operations and a fixture CLI; signature/architecture/LaunchServices responses are simulated. Those tests establish transaction behavior, not a successful clean-Mac installation or Apple signature assessment.

`npm run build` requires macOS, Node.js 24 or later, and selected Xcode command-line tools providing Swift 6. Apple Silicon is the app target; its deployment minimum is macOS 14. A source-build host must separately support its selected compiler. For example, Apple's Xcode 16/Swift 6 toolchain requires macOS 14.5 or later.

The local archive is `dist/Anti-Brain-Rot-local-source-build.zip`, with its matching `.manifest.json`. It is ad hoc signed and is not a public consumer installer. The app bundles `Contents/Resources/Build-Provenance.json`, the project MIT license and Microsoft's notice. Provenance binds version/build ID, source file hashes and toolchain. The external manifest additionally binds final signed executable/bundle bytes and the archive checksum. A private candidate is not byte-identically reproducible: its build UUID, signing and ZIP metadata may differ. Compare source identity and recorded outputs rather than claiming identical ZIPs.

## Installation and recovery

`CODEX_BINARY` selects an explicit executable. Otherwise the resolver checks known ChatGPT/Codex application locations and then PATH. An invalid explicit override fails; it never silently selects another runtime. The installer checks executable version and required JSON CLI capabilities. A CLI on PATH is not proof that desktop hooks or window routing work; declare the actual desktop runtime used for integration verification.

`npm run install:plugin` verifies current-source identity, ZIP checksum and safe entries, then stages on the destination filesystem. It verifies bundle identity/version, Apple Silicon support, minimum OS, signature and exact manifest inventory before stopping the prior GUI. It never intentionally terminates `--mcp` residents. Whole-bundle renames avoid merging stale resources. Only the two generated MCP/hook files are snapshotted/replaced; customized files or a marketplace owned by another checkout require explicit review.

Filesystem replacement and Codex registration are separate boundaries. A pre-registration failure restores owned filesystem state. If registration has been attempted, a later failure restores the app/generated files but reports **repair required**, retaining a private recovery journal and any available previous plugin cache. It does not claim the old registered plugin/trust state was restored. Re-run installation from the registered source after resolving the cause, review current hooks, fully quit/reopen Codex, and run `npm run verify:installed`. Never restore all Codex configuration to compensate for one plugin.

An interrupted process may leave `.anti-brain-rot-install.lock` and a sibling recovery directory under the user's Applications directory. Check that no installer is running, inspect the journal, and restore/repair the owned pair before explicitly removing that stale lock. Recovery journals contain local paths/configuration and must stay out of public artifacts.

`npm run uninstall:plugin` removes only the owned registration, generated configuration and app. It retains puzzles, streaks, preferences, event credentials and recovery data; there is no implicit personal-data purge. Other installed plugins keep their shared marketplace. Fully quit/reopen Codex so existing chats unload removed hook runtimes. Removal failures keep actionable error/repair status; retry after correcting the reported cause.

## Public binary gate

`npm run build:public` runs source validation, then requires an available **Developer ID Application** identity selected by `DEVELOPER_ID_APPLICATION` and an existing keychain `NOTARYTOOL_PROFILE`. An Apple Development identity or ad hoc signature cannot satisfy this gate. The public path enables hardened runtime and secure timestamps, submits to Apple, requires acceptance, staples/validates the ticket and performs Gatekeeper assessment before emitting `dist/Anti-Brain-Rot-public.zip`. It never falls back to local signing. Submission transport failures have bounded, disclosed retries; an interrupted upload can leave duplicate submissions, while a definitive rejection is not retried.

This pipeline is only a packaging gate. Consumer approval additionally requires an actual downloaded-artifact clean-profile launch, accurate setup/paused/idle status, explicit hook review, lifecycle integration and upgrade/removal evidence, with artifact/process/session identity recorded. The native walkthrough requires a visible host and an unoccluded isolated puzzle; correct deferral or withheld visibility receipts are not a completed walkthrough. Physical display/Space changes, accessibility, keyboard refusal timing, and remote-player behavior need their own observations. A generated manifest or green CI job cannot prove those experiences.

References: [OpenAI plugin packaging](https://developers.openai.com/plugins/build/plugins.md), [Apple Xcode requirements](https://developer.apple.com/xcode/system-requirements/), [Apple notarization](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution).
