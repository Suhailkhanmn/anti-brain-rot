# Anti Brain Rot

A little play while Codex works. Minimal brain games open during work, then show a ready prompt so you can choose when to switch back.

- Number patterns, matching pairs, lights out, and mini Sudoku.
- Difficulty follows Codex’s approximate work duration.
- Unfinished puzzles stay on your Mac.
- No accounts, analytics, or network requests from the game.
- Larger game boards, GitHub Primer light/dark palettes following your Mac’s appearance, and a saved **Quiet colors** preference.

[Design principles and source review](docs/attention-friendly-design.md).

## Install

Requires an Apple Silicon Mac running macOS 14 or later, Node.js 24, Xcode command-line tools with Swift 6, and the Codex desktop runtime bundled in `/Applications/ChatGPT.app`.

```sh
npm ci
npm run check
npm run build
npm run install:plugin
```

Review and trust the seven plugin hooks in Codex’s `/hooks` browser, then fully quit and reopen Codex once so existing chats load the plugin. After that, games open automatically for tasks in every project, including when another app is in front. When work finishes, a highlighted **Codex is ready** prompt appears below the puzzle. Choose **Switch to Codex** or **Keep playing**; completion never takes focus away from your puzzle. Questions and approvals return you to Codex, and the game returns when work resumes. Overlapping tasks share one uninterrupted puzzle until the remaining work finishes. Time estimates choose the next puzzle; they never replace the one you are solving. The window opens large and remembers your size. Use **Back to Codex** or Escape at any time; the menu bar also lets you pause automatic games.

The installer generates machine-specific hook and MCP configuration locally. Those files are excluded from Git. The existing `interlude` integration identifiers remain stable to preserve saved puzzles. The companion app and hook bundle are versioned independently so palette-only releases can retain the reviewed hook bundle. Codex can require a fresh hook review when the hook bundle changes.

## Check

```sh
npm test
npm run test:lifecycle
npm run test:installed
npm run verify:installed
```

The last two checks require the installed Mac app. `npm run test:codex` additionally uses the signed-in Codex runtime for a temporary real task, checking automatic start, tool attention, resume, and completion. It leaves the game open with its ready prompt, without changing puzzle progress. The build produces `dist/Anti-Brain-Rot.zip` with an ad hoc signed local application; this is not an Apple-notarized public installer.
