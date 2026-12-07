# Live GUI testing

The installed app is the person's active work surface. Never launch a disposable GUI copy while its GUI is running: the identical puzzle windows look like a product bug and can play audio on both displays.

- Use the installed app for live checks without answering puzzles or changing the person's streak.
- Every disposable GUI entry point must call `requireIsolatedGuiTest` from `scripts/gui-test-support.mjs` before creating or launching a copy, and recheck isolation while it runs.
- Run isolated GUI walkthroughs outside active Codex work, with the main app quit. Do not pause automatic games or clear real task tracking to force a test to run.
- Keep MCP and hook helper processes running; they are headless and are not duplicate puzzle windows.
- Clean up every disposable process, registration and profile before returning control.
