# Anti Brain Rot — brain games for Codex

**Give your brain something to do while Codex codes.**

A macOS companion and Codex plugin for OpenAI Codex. Play weird trivia, mental math, and Sudoku while your AI coding agent works. Get a clear notice when Codex finishes or needs your answer, then return when you choose.

[![Source checks](https://github.com/Suhailkhanmn/anti-brain-rot/actions/workflows/source-readiness.yml/badge.svg)](https://github.com/Suhailkhanmn/anti-brain-rot/actions/workflows/source-readiness.yml)

[Install from source](#install-from-source) · [How it works](#how-it-works) · [Report an issue](https://github.com/Suhailkhanmn/anti-brain-rot/issues) · [MIT license](LICENSE)

## How it works

1. **Send a task to Codex.** A centered prompt offers **Continue to app** or **Stay in Codex**. After five seconds, the game opens by default. Short tasks that finish before the countdown do not interrupt you.
2. **Play while it works.** Switch between Quiz, Mental Math, and Sudoku using the bottom tabs. Your unfinished puzzles and daily streak are saved locally.
3. **Return on your terms.** A highlighted **Codex is ready** notice appears below the puzzle when all tracked work is done. Switch back or keep playing—completion never pulls you out of the game automatically.

If Codex asks a question, **Codex has questions → Answer in Codex** appears in the same place. Approval requests show **Codex needs approval → Review in Codex**. Pending questions stay visible while Codex continues independent work; answering clears them. The app never approves a Codex action for you.

## What you can play

- **Weird trivia:** odd true stories, funny answer choices, and a sourced reveal. The opening question is “Two frogs got divorced.”
- **Mental math:** quick arithmetic and number challenges, with difficulty informed by the approximate work estimate.
- **Mini Sudoku:** a small grid you can pick up and put down without losing your place.
- **More games:** number patterns, number pairs, memory, Lights Out, and strange thought questions in Settings → More games.

Switching games restores your saved round. **Next** and **Skip** deliberately start something new. Daily streaks count completed activities, and everything survives app restarts and updates.

## One screen or two

| Setup | Behavior |
| --- | --- |
| One display | Opens in native macOS full screen, unless you choose windowed mode. Escape leaves full screen; Escape again returns to Codex. |
| Multiple displays | Opens one companion window on another display, keeping Codex available and preserving keyboard focus. |

Choose System appearance or one of 19 VS Code color themes. Notification buttons stay high contrast, and interface animations respect reduced-motion settings.

An optional **Brain rot video** pane plays looping Subway Surfers gameplay beside the puzzle. It requests 2× speed and starts unmuted at 100% player volume, without changing system volume. Hide or mute it anytime. Video requires YouTube and an internet connection; puzzles run locally. [Video and privacy details](PRIVACY.md#youtube-video).

## Install from source

**Current version: 2.0.6, source alpha.** Supports Apple Silicon Macs, with an app deployment minimum of macOS 14. Manual Codex desktop installation is required. There is currently no notarized, one-click app download.

You need:

- OpenAI Codex desktop with manual plugin and lifecycle-hook support.
- Node.js 24 or later.
- Xcode command-line tools providing Swift 6 or later. Your build Mac must support the selected toolchain; that can require a newer macOS version than the app's deployment minimum.

```sh
git clone https://github.com/Suhailkhanmn/anti-brain-rot.git
cd anti-brain-rot
npm ci
npm run validate:source
npm run build
npm run install:plugin
```

Then:

1. Open Codex's `/hooks` browser and review and trust the **seven local lifecycle hooks**.
2. Fully quit and reopen Codex so existing chats load the integration.
3. Verify the installation:

```sh
npm run verify:installed
npm run test:installed
```

Keep the source checkout in place: the manual plugin installation references it. The installer discovers your Codex runtime; use `CODEX_BINARY` to select a specific executable if necessary. Hook-based plugins use [manual desktop installation](https://developers.openai.com/plugins/build/plugins.md) and are not eligible for the public plugin directory.

## Controls and troubleshooting

- **Stay in Codex** skips the game for the current task. The next task gets a fresh opening choice.
- **Pause automatic games** is available from the app's menu-bar controls.
- **Codex is ready** waits for all tracked work to finish. A question or an unfinished task is not completion.
- If no eligible Codex window is visible, automatic opening waits rather than guessing a display.
- If the video cannot connect or play, use **Retry Brain rot video**, or hide it and continue the puzzle.
- For setup status and the last received signal, open the app's **Open puzzle or status** menu action. Installation alone does not establish hook trust.

To uninstall the integration and app:

```sh
npm run uninstall:plugin
```

Quit and reopen Codex afterward. Uninstallation retains saved puzzles, streaks, preferences, and local event credentials. [Installation, recovery, and distribution details](docs/release-readiness.md).

## Privacy, development, and limits

No project account, app analytics endpoint, or automatic diagnostic upload. Puzzles and streaks stay on your Mac. Lifecycle hooks use task identifiers, tool names, and work state; they do not read chat text, question contents, or project files. Optional video contacts YouTube. See [Privacy](PRIVACY.md) and [Security](SECURITY.md).

Built with Swift/AppKit, WKWebView, TypeScript, and a local MCP server. To contribute, [open an issue](https://github.com/Suhailkhanmn/anti-brain-rot/issues) with the problem and your macOS/Codex versions, or submit a focused pull request. Run `npm run validate:source` before submitting. Do not include chat screenshots, personal paths, generated hook configuration, or unredacted logs.

This is an early source release. Physical display hot-plug, three-display setups, every macOS Spaces arrangement, and VoiceOver timing are not comprehensively tested. The source alpha is a waiting-time activity, with no claim to treat ADHD or improve cognition. [Design and accessibility limits](docs/attention-friendly-design.md).

## License and credits

[MIT](LICENSE). Independent project; not affiliated with OpenAI, Microsoft, or the Subway Surfers creators.

VS Code palettes are adapted from [Microsoft VS Code](https://github.com/microsoft/vscode/tree/1.149.0/extensions), with its [license notice](LICENSES/microsoft-vscode.txt) retained. Gameplay is [embedded from Orbital — No Copyright Gameplay](https://www.youtube.com/watch?v=AwQSObT2VCo), not bundled or covered by this project's MIT license. Quiz reveals link to factual sources; arithmetic and number games take inspiration from Matiks. [Content sources and verification](docs/content-provenance.md).
