# Anti Brain Rot

A little play while Codex works. Minimal brain games open during work, then show a ready prompt so you can choose when to switch back.

Before switching away from Codex, a small prompt centered on Codex’s display offers **Continue to app** or **Stay in Codex**. It opens the app automatically after five seconds without taking keyboard focus during the countdown. Choosing Stay applies to the current work, including tool calls and resumes; the next submitted task gets a fresh choice. Tasks that finish or are cancelled before the countdown ends never open the app. Attention pauses the invitation and gives a fresh five-second choice when work resumes. An already-visible game continues without another prompt.

- Start with **Quiz**: 20 original questions from the approved question bank, with funny setups, four playful answer choices, and a sourced factual reveal. An answer completes the quiz for your daily streak, whether you guessed right or wrong. Fresh quizzes open with “Two frogs got divorced.” The remaining questions shuffle, and each deck uses every question before repeating.
- Bottom navigation puts **Quiz**, **Mental Math**, and **Sudoku** one tap away. Each activity keeps its saved progress and answer reveal when you switch. Other games remain under Settings → More games.
- A daily streak and personal best, saved locally. Answer a quiz, finish a puzzle, or explicitly complete a reflection to count a day; repeats on the same day do not inflate it.
- A compact streak indicator, bottom activity tabs, a **Hide video / Show video** toggle, and Settings for themes, quiet colours, full screen, and other games. Hiding the video gives the activity the whole window, pauses playback, and stays hidden across new tasks and app restarts.
- Automatic game selection follows Codex’s approximate work duration, avoids immediate repeats, and preserves the round you are solving. You can also choose a game yourself.
- Unfinished puzzles stay on your Mac.
- Puzzles stay local. A separate Subway Surfers video starts unmuted at 100% player volume, plays at 2× speed, and loops through YouTube’s privacy-enhanced player. It requires an internet connection.
- On one display, a native full-screen view split equally between puzzle and video. On multiple displays, a companion window fills the other display’s usable area while Codex keeps keyboard focus. Submitted follow-ups offer to reopen a hidden companion; unfinished reading and puzzles stay intact.
- All 19 built-in VS Code color palettes, a saved **Theme** picker, **System** appearance, and a separate **Quiet colors** preference.

[Design principles and source review](docs/attention-friendly-design.md).

Theme palettes come from [Microsoft VS Code 1.149.0](https://github.com/microsoft/vscode/tree/1.149.0/extensions), including registered defaults for omitted colors. Text and puzzle-control contrast is adapted for readability. Microsoft’s MIT notice is included in `LICENSES/microsoft-vscode.txt` and the app bundle.

The video is [portrait Subway Surfers gameplay by Orbital — No Copyright Gameplay](https://www.youtube.com/watch?v=AwQSObT2VCo), embedded from the creator’s channel, beginning 30 seconds into the run at 2× speed. Its player has a separate temporary browser store and no access to puzzle storage or the game’s native bridge. YouTube may show its own controls or advertising.

The quick arithmetic and number puzzles take inspiration from [Matiks](https://apps.apple.com/us/app/matiks-brain-games-puzzles/id6738620563). Thought questions are original open-ended prompts with a possible perspective, without automated grading or claims of cognitive improvement.

## Install

Requires an Apple Silicon Mac running macOS 14 or later, Node.js 24, Xcode command-line tools with Swift 6, and the Codex desktop runtime bundled in `/Applications/ChatGPT.app`.

```sh
npm ci
npm run check
npm run build
npm run install:plugin
```

Review and trust the seven plugin hooks in Codex’s `/hooks` browser, then fully quit and reopen Codex once so existing chats load the plugin. After that, games open automatically for tasks in every project, including when another app is in front. When work finishes, a highlighted **Codex is ready** prompt appears below the puzzle. Choose **Switch to Codex** or **Keep playing**; completion never takes focus away from your puzzle. Questions and approvals return you to Codex; on multiple displays the companion stays visible and its video pauses until work resumes. Overlapping tasks share one uninterrupted puzzle. The ready prompt appears only after all tracked work has finished. A new task hides it immediately, and a follow-up clears the older completion from that same chat. Completions from other chats wait until no work remains. Keep playing or returning to Codex acknowledges the visible notices. Work tracking and your opening choice survive app updates and restarts within the same Codex process; restarting Codex starts a fresh ledger. Time estimates choose the next puzzle; they never replace the one you are solving. On one screen the app opens in native full screen, with the puzzle on the left and video on the right. With multiple screens, it opens on a display other than the one containing the frontmost Codex window, without activating the game or creating a full-screen Space. Placement is checked on every new submitted task, using window geometry only. Closing the companion hides it until the next submitted task. **View in Codex** keeps the companion visible; the close button hides it. **Exit full screen** or Escape leaves full screen; your choice and window size are remembered. **Back to Codex** returns immediately (Escape also returns when windowed). Video pauses while the app is hidden and resumes without restarting when work continues. A new submitted task starts playback when video is enabled, even if the player was manually paused during the previous task. A hidden video stays paused. YouTube’s controls let you pause, mute, or adjust its volume; the menu bar also lets you pause automatic games.

The installer generates machine-specific hook and MCP configuration locally. Those files are excluded from Git. The existing `interlude` integration identifiers remain stable to preserve saved puzzles. The companion app and hook bundle are versioned independently so interface-only releases can retain the reviewed hook bundle. Codex can require a fresh hook review when the hook bundle changes.

## Check

```sh
npm test
npm run test:lifecycle
npm run test:installed
npm run verify:installed
```

The last two checks require the installed Mac app. `npm run test:codex` additionally uses the signed-in Codex runtime for a temporary real task, checking the five-second opening choice, tool attention, resume, and completion. Start with the game hidden so the opening choice can be exercised. It verifies that ready notices stay hidden while a parent task is still active, and removes its own test completions without changing puzzle progress. The build produces `dist/Anti-Brain-Rot.zip` with an ad hoc signed local application; this is not an Apple-notarized public installer.
