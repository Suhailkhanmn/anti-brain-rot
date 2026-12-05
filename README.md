# Anti Brain Rot

A little play while Codex works. Minimal brain games open during work and return you to Codex when it finishes or needs your attention.

- Number patterns, matching pairs, lights out, and mini Sudoku.
- Difficulty follows Codex’s approximate work duration.
- Unfinished puzzles stay on your Mac.
- No accounts, analytics, or network requests from the game.
- Larger game boards, light/dark palettes, and a saved **Quiet colors** preference.

[Design principles and source review](docs/attention-friendly-design.md).

## Install

Requires an Apple Silicon Mac running macOS 14 or later, Node.js 24, Xcode command-line tools with Swift 6, and the Codex desktop runtime bundled in `/Applications/ChatGPT.app`.

```sh
npm ci
npm run check
npm run build
npm run install:plugin
```

Review and trust the six plugin hooks in Codex’s `/hooks` browser, then fully quit and reopen Codex once so existing chats load the plugin. After that, games open automatically for tasks in every project, including when another app is in front. Completion and interruption close the game immediately; questions and approvals return you to Codex. Overlapping tasks keep the game open until the remaining work finishes. Use **Back to Codex** or Escape at any time; the menu bar also lets you pause automatic games.

The installer generates machine-specific hook and MCP configuration locally. Those files are excluded from Git. The existing `interlude` integration identifiers remain stable to preserve saved puzzles. Codex can require a fresh hook review after an update.

## Check

```sh
npm test
npm run test:lifecycle
npm run test:installed
npm run verify:installed
```

The last two checks require the installed Mac app. The build produces `dist/Anti-Brain-Rot.zip` with an ad hoc signed local application; this is not an Apple-notarized public installer.
