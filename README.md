# Anti Brain Rot

A little play while Codex works. Solve a small puzzle, keep your place, and choose when to return.

Version 2.0.5 is a **source alpha for manual Codex desktop installation**. It targets Apple Silicon Macs running macOS 14 or later. A local source build is not a notarized consumer download.

## The ritual

A prompt centered on Codex's display offers **Continue to app** or **Stay in Codex**. Continue opens immediately; otherwise it opens after five seconds without taking keyboard focus during the countdown. Stay suppresses opening for the current work, including its resumes. The next submitted task gets a fresh choice. Work that ends before the countdown never opens a game.

**Quiz**, **Mental Math**, and **Sudoku** stay one tap away. Settings → More games contains Number patterns, Number pairs, Memory, Lights out, Strange questions, and Surprise me. Switching activities, including Surprise me, restores their saved rounds. **Next** or **Skip** deliberately replaces the current round. Unfinished games, quiz reveals, preferences, and your daily streak stay on this Mac across app restarts and updates. A fresh quiz starts with “Two frogs got divorced.”

The status distinguishes idle, working, waiting, and ready. A compact completion row below the puzzle appears only after all tracked work has ended and a real completion remains to acknowledge. Completion never switches focus automatically. Choose **Switch to Codex** or **Keep playing**. Returning acknowledges the eligible visible notices; hidden completions remain pending while other work continues.

On one display, the app uses native full screen, unless you have chosen windowed mode. Escape leaves full screen; Escape when windowed returns to Codex. On multiple displays, a companion opens on a display other than the frontmost eligible visible Codex window, preserving keyboard focus. If no eligible host window can be located, automatic opening waits rather than guessing. Questions show **Codex has questions** below the puzzle with **Answer in Codex**. Approvals use **Review in Codex**. The puzzle stays visible and video pauses; return when you choose. Async questions remain visible while Codex continues independent work, until you reply or that task ends. Answering clears the notice, and returning from an answer gets the usual five-second opening choice. After cancellation with no completion, an already-visible companion stays idle with video paused; hidden surfaces stay hidden. A single-screen cancellation closes the game without an explicit activation request.

Open the app or its menu-bar **Open puzzle or status** action for saved-puzzle access, pause status, last received signal, or setup guidance. “Setup not verified” means setup has not been established; a past signal does not prove the current hooks are operational. **Pause automatic games** stops automatic opening. Closing a companion hides it until the next submitted task.

## Video and appearance

Optional Subway Surfers video uses YouTube and the internet. It starts **unmuted at 100% player volume**, requests **2× playback**, and loops. It never changes macOS system volume. YouTube may show ads; its player controls can pause, mute, change volume, or select another supported rate. Manual rate choices remain in effect for that player session. A new task resumes enabled playback; **Hide Brain rot video** pauses it and remembers that choice across tasks and restarts. A new player requests the initial settings again. The first opening invitation discloses this and offers an **Include Brain rot video** checkbox before remote playback; leaving it enabled preserves these defaults.

The video pane stays dark with an explicit loading or paused state until playback starts. A connection or playback timeout offers **Retry Brain rot video**; puzzles remain usable. YouTube's embed and controls load in parallel, and an already-loaded player is reused across tasks.

Choose System or any of 19 VS Code palettes in Settings, plus a separate Quiet colours preference. Puzzle motion follows the macOS reduced-motion preference; this does not stop the separate video. [Design behavior and accessibility limits](docs/attention-friendly-design.md), [privacy](PRIVACY.md), and [security boundaries](SECURITY.md).

## Build and install from source

You need Node.js 24 or later, a compatible Xcode command-line toolchain providing Swift 6 or later, and a Codex desktop runtime with manual plugin and hook support. The source-build host must support that toolchain; the app's macOS 14 minimum does not establish the toolchain's host requirements. The installer discovers Codex in installed apps or PATH and checks its required plugin capabilities. Set `CODEX_BINARY` to an explicit executable if discovery selects the wrong installation; an invalid explicit path fails instead of selecting another runtime.

```sh
npm ci
npm run check
npm test
npm run test:lifecycle
npm run test:authentication
npm run build
npm run install:plugin
```

The local build produces `dist/Anti-Brain-Rot-local-source-build.zip` and `dist/Anti-Brain-Rot-local-source-build.manifest.json`. The manifest identifies source, toolchain, bundle files, and archive checksum. Keep the source checkout available: the manually installed plugin references it.

Review and trust the **seven local hooks** in Codex's `/hooks` browser, then fully quit and reopen Codex so existing chats reload the integration. Installation is not the same as hook trust or operational verification. The app never approves Codex actions. Hook-containing plugins use manual desktop installation and are [currently ineligible for the public plugin directory](https://developers.openai.com/plugins/build/plugins.md).

Check the installed candidate after review:

```sh
npm run verify:installed
npm run test:installed
```

These compare the installed app with the local build manifest. Verification checks hook definitions and trust in a fresh runtime; it cannot prove existing chats reloaded their in-memory configuration. The native protocol tests do not simulate a real Codex task or prove display behavior. `npm run test:native-flow` uses a separate temporary app/profile for the invitation, overlap, attention, Ready and cancellation flow; `npm run test:codex` performs a bounded real task and follow-up, binding received hooks to their process/chat/turn. These do not answer your puzzles or change your streak.

Run the isolated native walkthrough outside active Codex work with the main app quit. Its preflight refuses to create a second GUI while the installed app is running, and it rechecks isolation during the flow. For live checks during Codex work, use the installed app. Keep Codex visible on the current Space for a native walkthrough; an occluded or missing host is not a passing visibility check.

If installation reports **repair required**, retain its recovery information, resolve the stated cause, then rerun installation and review hooks again. Do not assume a failed plugin-registration step left a working integration.

## Remove

```sh
npm run uninstall:plugin
```

Removal unregisters the owned integration before removing the app and generated configuration. It retains puzzles, streaks, preferences, local event credentials, and installation recovery data. Fully quit and reopen Codex afterward to unload existing hook runtimes. Removing only the app can leave broken hooks; there is no automatic personal-data purge command.

## Release boundary

The source checks cover current-source game/persistence behavior, lifecycle models, authentication, and installer failure cases. Native focus and layout need observation against the exact candidate. Physical display hot-plug, three-display setups, all Spaces arrangements, and keyboard/VoiceOver refusal within the five-second invitation are not certified by this source alpha. Display changes use conservative windowed rehoming; do not infer comprehensive hardware support from synthetic geometry tests.

A normal public download additionally needs Developer ID signing, hardened runtime, notarization/stapling, Gatekeeper assessment, and an actual downloaded-artifact clean-profile setup/recovery check. `npm run build:public` requires a configured `DEVELOPER_ID_APPLICATION` identity and `NOTARYTOOL_PROFILE` keychain profile; it fails closed when these are unavailable. It does not publish anything. An Apple Development or ad hoc signature does not satisfy this channel. See [Apple's distribution requirements](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution).

## Sources and license

Project source is [MIT licensed](LICENSE). VS Code palettes are adapted from [Microsoft VS Code 1.149.0](https://github.com/microsoft/vscode/tree/1.149.0/extensions), with readability adjustments. Microsoft's full notice is retained in `LICENSES/microsoft-vscode.txt` and the app bundle. [Content provenance and verification limits](docs/content-provenance.md) records the quiz, video, and theme source checks.

The [Subway Surfers gameplay by Orbital — No Copyright Gameplay](https://www.youtube.com/watch?v=AwQSObT2VCo) is embedded from its creator's channel, starting 30 seconds into the run. It is not bundled or claimed as project-owned content; the source license does not grant rights to the video. Quiz reveals link to factual sources. Arithmetic and number games take inspiration from [Matiks](https://apps.apple.com/us/app/matiks-brain-games-puzzles/id6738620563). Strange questions are original prompts without automated grading. This is a waiting-time activity, with no claim to treat ADHD or improve cognition.
