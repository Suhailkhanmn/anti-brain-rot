# Privacy

Anti Brain Rot keeps game state on your Mac. It has no project account, app analytics endpoint, or automatic diagnostic upload.

## Local information

The local game WebView saves puzzle entries, quiz answers and question order, streak dates, selected activity, theme, and color preference in WebKit storage. Native preferences retain window/video choices, pause state, and the last received Codex signal time. Recent work and pending input are saved in a private atomic snapshot file. Work tracking uses task/session identifiers, hook events, tool names, pending input state, and approximate duration; the game does not read question text, tool arguments, chat text or project files.

A local per-install authentication key and event receipts protect lifecycle ingress. They remain on this Mac and survive updates. Local macOS diagnostics can contain lifecycle/task identifiers, app/build identity, display geometry, focus transitions, video playback state, and error information. Review and redact logs before sharing them. No diagnostic log is automatically sent to the project.

The app uses window geometry to choose a display. It does not read Codex window titles or pixels, capture the screen, or require Accessibility permission for that routing.

## YouTube video

Showing the optional video contacts YouTube through its privacy-enhanced embedded player and external player API. YouTube receives network/device information such as your IP address and may show advertising or use its own player storage. “Privacy-enhanced” does not mean no external traffic or no data collection; [YouTube's embedded-player information](https://support.google.com/youtube/answer/171780) and [Google's privacy policy](https://policies.google.com/privacy) describe its service.

The video uses a separate temporary WebKit data store with no access to puzzle storage or the game's native bridge. It starts unmuted at 100% player volume, requests 2× speed, and loops. It does not change system volume. Player controls can pause, mute, change volume, or choose a supported playback rate. Hide video pauses it and remembers the choice; a temporary player store is recreated when the app restarts. Opening a quiz source uses your normal browser and that site's privacy rules.

## Retention and removal

`npm run uninstall:plugin` removes the owned integration and app while retaining puzzles, streaks, preferences, event credentials, and installation recovery data. Quit and reopen Codex afterward so existing chats unload their hooks. There is no cloud copy or cross-device synchronization provided by the app, and no automatic personal-data purge command. Reset work tracking repairs only tracking; it does not erase games or streaks.
