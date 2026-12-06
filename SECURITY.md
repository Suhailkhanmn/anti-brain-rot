# Security boundaries

Anti Brain Rot is a local macOS companion with a manually trusted Codex desktop plugin. Its hooks report lifecycle events; they never approve, block, or complete Codex work on the user's behalf.

## Lifecycle ingress

The custom URL receiver accepts authenticated, versioned lifecycle envelopes from the local helper. A per-install HMAC key, current Codex-process binding, sequence handling, and persisted replay receipts protect against forged external URLs and duplicate delivery. Authentication happens before game state or presentation changes. Rejected untrusted events receive bounded local diagnostics; the receiver does not request focus, show a modal or opening countdown, or mutate work/game state. The operating system controls application activation when an external link opens an app, so code-level rejection is not a guarantee about every external launcher’s focus behavior.

This boundary does not protect against arbitrary malicious software already running as the same macOS user, reading local secrets, or invoking the legitimate helper. Local file permissions are not isolation from that adversary. Replay receipts are committed before the work snapshot, so a crash between those writes can lose a signal; delivery is not an exactly-once transaction. If tracking is stale after a crash, pause automatic games, then resume them before sending the next task. Saved puzzles and streaks are separate. Event authentication provides integrity, not encryption of OS-level URL delivery. Do not share generated hook configuration, local authentication material, or unredacted diagnostics publicly.

## Game and remote content

The local game has a restrictive content security policy, no network connection capability, and file-only navigation. The remote YouTube player is a separate WebView with a temporary browser store and no access to puzzle storage or the game's native message handler. Factual quiz links open externally through validated HTTPS URLs. YouTube remains a third-party service; the app's MIT license does not cover its content or service behavior.

## Installation and distribution

Installation preflights runtime capabilities and candidate identity, stages the app, retains recoverable owned state, and verifies registration. A failure can require explicit repair; retained recovery information must not be mistaken for a successful rollback. Removal checks the owned registration before deleting the app and preserves personal data. Neither operation should change unrelated Codex configuration.

The local source-build archive is ad hoc signed and is not a public consumer installer. A normal downloadable release needs Developer ID signing, hardened runtime, notarization/stapling, Gatekeeper assessment, and clean-profile downloaded-artifact verification. The public build path fails if required signing/notarization configuration is missing; it does not substitute another signature or publish the result. Never disable Gatekeeper or strip a downloaded app's quarantine to present a failed distribution check as a pass.

Use source and artifact manifests to identify the exact candidate. A green source test does not prove installed-app focus, screen routing, hook trust, or comprehensive hardware/accessibility support. See the current limits in [README](README.md).
