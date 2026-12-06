# Attention-friendly play

For someone waiting for Codex, make one small activity easy to begin, leave, and return to without losing their place. The product supports that ritual; it does not claim to treat ADHD or improve cognition.

## Current experience

| Need | Behavior |
| --- | --- |
| Decide whether to switch | A centered five-second invitation offers Continue or Stay. Stay applies to the current work; completion never switches focus automatically. |
| Keep a place | Each activity retains its own puzzle or quiz reveal. Switching tabs or choosing Surprise me restores an existing round; Next or Skip explicitly replaces it. |
| Understand work state | Idle, working, waiting, and ready have distinct text labels. Completion notices wait until all tracked work ends. Color is a supporting cue. |
| Choose an activity | Quiz, Mental Math, and Sudoku stay visible. Five other activities and Surprise me are under Settings → More games. |
| Control stimulation | Hide video pauses the separate YouTube player and is remembered. Quiet colours reduces puzzle color variation; themes and system reduced motion are separate preferences. |
| Stop or return | Codex, Keep playing, the close control, and Escape provide explicit exits. A cancelled companion can remain idle with video paused; it does not invent a completion. |
| Recover safely | Unreadable preferences or invalid saves offer scoped recovery. Failed writes remain actionable; unrelated games and streaks are retained. |

The optional video loops and starts with sound at 100% player volume and an initial 2× request. Its controls can change playback; the app does not change system volume. Reduced motion applies to puzzle effects, not the video. A local daily streak records real quiz answers, completed puzzles, or explicitly completed reflection; it is not evidence of cognitive benefit.

## Interface principles

Use familiar system type, short instructions, whitespace, and a stable primary navigation. Keep long quizzes and explanations scrollable inside the activity area. Compact windows reflow header actions; dialogs scroll without losing access to their close control. Keyboard focus remains visible and follows the selected activity or restored game control. Important answers use checks, marks, outlines, text, and accessible labels as well as color. Solarized Dark quiz copy stays white.

These choices follow [W3C cognitive accessibility guidance](https://www.w3.org/TR/coga-usable/), [text contrast guidance](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), [target-size guidance](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html), and [reduced-motion guidance](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html). They are design requirements, not a certification of every rendered state or a universal attention-support palette.

## Verification boundary

Source-driven checks exercise saved-round preservation, parsing/recovery, activity focus, and truthful lifecycle status. A rendered review must separately inspect long content, compact/large windows, themes, keyboard navigation, and reduced motion against the actual candidate.

Earlier four-game rendering measurements do not certify this eight-activity release. Physical display hot-plug, three displays, all Spaces configurations, and keyboard/VoiceOver discovery and refusal within the five-second invitation remain unverified source-alpha limits. Do not infer real focus behavior from a state-machine pass or claim clinical effectiveness from interface tests.
