# Attention-friendly play

For someone waiting for Codex, make it easy to start one small puzzle, see what changed, and return to their work without losing progress.

## What was reviewed

This is a broad, de-duplicated review of public Claude/Codex attention, communication, study, and reading-support skills, not a complete census of every public skill. GitHub searches for ADHD and dyslexia in SKILL.md return thousands of incidental mentions, mirrors, reasoning tools, and unrelated files. No matching attention/reading skill was found in the installed local skill directories. The source files below were read as design references, not installed or executed.

Community skill instructions describe their authors’ preferences. They do not establish clinical effectiveness, a universal ADHD palette, or evidence that brain games treat ADHD. Their medical explanations and absolute claims were not adopted. The game is a waiting-time activity.

## Principles used in the interface

| Principle | Design decision |
| --- | --- |
| Make the first action obvious | One puzzle opens directly. The title is the action; the instruction is one short sentence. |
| Keep orientation stable | The header, centered board, feedback, and exit keep their places. Keyboard focus survives tile redraws. |
| Use color as a cue | A muted canvas surrounds tactile violet tiles. Revealed pairs gain color; shape, checks, outlines, and labels also communicate state. |
| Make progress visible | Six small pair markers, squares remaining, and lights remaining show real puzzle state. No failure scoreboard or streak pressure. |
| Respect reading effort | Familiar system sans serif, sentence case, short instructions, clear contrast, and larger controls. No forced word-prefix emphasis. |
| Give control over stimulation | One persistent Quiet colors switch, system light/dark appearance, reduced-motion support, and no looping animation or sound. |
| Make stopping easy | Escape and Back to Codex stay visible. No forced next round. Saved progress and automatic handoff remain intact. |

The palette and tactile treatment are design hypotheses, not medical prescriptions. Whether they feel inviting, calm, and easy to leave is for the user to judge in real use.

## Primary accessibility guidance

- [W3C cognitive accessibility guidance](https://www.w3.org/TR/coga-usable/): clear structure, concise language, stable controls, whitespace, user control, and personalization.
- [WCAG contrast minimum](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html): check text colors against their actual backgrounds.
- [WCAG target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html): controls exceed the minimum; game targets are at least 44 px.
- [WCAG interaction animation](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html): respect reduced motion and keep feedback brief.

## Skill sources and boundaries

- [ayghri/i-have-adhd — skills/i-have-adhd/SKILL.md](https://github.com/ayghri/i-have-adhd/blob/HEAD/skills/i-have-adhd/SKILL.md): Communication, study, or reading reference; practical patterns were compared with the accessibility guidance above.
- [itsAalaa7/adhd-study-coach — claude-ai-skill/adhd-study-coach/SKILL.md](https://github.com/itsAalaa7/adhd-study-coach/blob/eec04896c443b76d34546698905ec0911fa3f17f/claude-ai-skill/adhd-study-coach/SKILL.md): Communication, study, or reading reference; practical patterns were compared with the accessibility guidance above.
- [Integralist/agent-skills — .agents/skills/voice-adhd/SKILL.md](https://github.com/Integralist/agent-skills/blob/d5a206ad5451fbaa3718f78f98c09f523a26ae8f/.agents/skills/voice-adhd/SKILL.md): Communication, study, or reading reference; practical patterns were compared with the accessibility guidance above.
- [dsx0511/adhd-copilot — skills/adhd-copilot-en/SKILL.md](https://github.com/dsx0511/adhd-copilot/blob/1f428ec936f3cd703708c37ef41cc4b544b12432/skills/adhd-copilot-en/SKILL.md): Communication, study, or reading reference; practical patterns were compared with the accessibility guidance above.
- [halbritt/striatum — skills/optional/adhd/SKILL.md](https://github.com/halbritt/striatum/blob/82f75accae68a2efd23d928bc2cc5920d45e4737/skills/optional/adhd/SKILL.md): Divergent agent reasoning, not a reader accommodation.
- [BelgacemElbar/adhd-friendly — skills/adhd-friendly/SKILL.md](https://github.com/BelgacemElbar/adhd-friendly/blob/c1bd7635ed2c776c907ef24acf98f087877d22dd/skills/adhd-friendly/SKILL.md): Communication, study, or reading reference; practical patterns were compared with the accessibility guidance above.
- [MarcoZorn/adhd-mode — skills/adhd/SKILL.md](https://github.com/MarcoZorn/adhd-mode/blob/c34ff8168460f38de6956435a162dbb7255cba86/skills/adhd/SKILL.md): Brainstorm orchestration, not an attention-support interface.
- [fixpoint-labs/flow-state-dev — .agents/skills/adhd/SKILL.md](https://github.com/fixpoint-labs/flow-state-dev/blob/640ad6f4ea7f3600e244270f3763d2f65c2a3d43/.agents/skills/adhd/SKILL.md): Divergent agent reasoning, not reader-support guidance.
- [itsmostafa/agent-skills — skills/adhd/SKILL.md](https://github.com/itsmostafa/agent-skills/blob/0e46f947933010cebf7952d8e9a26e2b51d856dc/skills/adhd/SKILL.md): Communication, study, or reading reference; practical patterns were compared with the accessibility guidance above.
- [nickolaslin33/agent-skills — skills/eli-adhd-5/SKILL.md](https://github.com/nickolaslin33/agent-skills/blob/be080cb891eefe488cb4cfe76e13e91aa6ae4d36/skills/eli-adhd-5/SKILL.md): Communication, study, or reading reference; practical patterns were compared with the accessibility guidance above.
- [liigoQi/defficiency-skills — adhd/SKILL.md](https://github.com/liigoQi/defficiency-skills/blob/0f0a0230e82485651b44a9c2f6bf46052de747bd/adhd/SKILL.md): A deliberately distracting parody, not an accessibility reference.
- [Project-A-L-I-C-E/Skills-ADHD-mentor — skills/adhd-language-tutor/SKILL.md](https://github.com/Project-A-L-I-C-E/Skills-ADHD-mentor/blob/55e2098b78f0d215fdf34e631ff77d59be6703ef/skills/adhd-language-tutor/SKILL.md): Communication, study, or reading reference; practical patterns were compared with the accessibility guidance above.
- [kamkie/agent-customizations — skills/dyslexia-friendly-formatter/SKILL.md](https://github.com/kamkie/agent-customizations/blob/eb5867ec9cdc9dfa4a4977a93cb2f3f5810ffc8d/skills/dyslexia-friendly-formatter/SKILL.md): Communication, study, or reading reference; practical patterns were compared with the accessibility guidance above.
- [charliecpeterson/claude-config — skills/dyslexia-friendly/SKILL.md](https://github.com/charliecpeterson/claude-config/blob/353dc5114c57ce462bf570525152f238bdfe25aa/skills/dyslexia-friendly/SKILL.md): Communication, study, or reading reference; practical patterns were compared with the accessibility guidance above.
- [HoganMcDonald/system_settings — roles/agents/files/skills/dyslexia/SKILL.md](https://github.com/HoganMcDonald/system_settings/blob/cb6839b8c40f5ed7d9b95f15032c9a152c41bd1d/roles/agents/files/skills/dyslexia/SKILL.md): Communication, study, or reading reference; practical patterns were compared with the accessibility guidance above.
- [krak3n/dots — dot_claude/skills/dyslexia-friendly-output/SKILL.md](https://github.com/krak3n/dots/blob/11072619a8525cda6eb3861ce993218c32f9e82b/dot_claude/skills/dyslexia-friendly-output/SKILL.md): Communication, study, or reading reference; practical patterns were compared with the accessibility guidance above.
- [zyx1121/i-have-dyslexia — skills/i-have-dyslexia/SKILL.md](https://github.com/zyx1121/i-have-dyslexia/blob/effc51530edfafc9365a6cb1c4a55f58d7498548/skills/i-have-dyslexia/SKILL.md): Communication, study, or reading reference; practical patterns were compared with the accessibility guidance above.
- [CoveMB/research-skills-plugin — skills/dyslexia-friendly-prose-editor/SKILL.md](https://github.com/CoveMB/research-skills-plugin/blob/bf277105af42839da848432e137741b2082acd65/skills/dyslexia-friendly-prose-editor/SKILL.md): Meaning-preserving reading/editing reference; preserve uncertainty rather than making unsupported claims more readable.
- [ruvnet/Bot-Generator-Bot — skills/bgb-bionic-reading-method/SKILL.md](https://github.com/ruvnet/Bot-Generator-Bot/blob/45a8ff6175b1f0cce8b4e6daa300ef0fb91358b3/skills/bgb-bionic-reading-method/SKILL.md): Reading formatter reference. It explicitly treats preference as individual and avoids promises of faster reading; word-prefix formatting was not needed here.
- [assafkip/founder-skills — neurodivergent-founder](https://github.com/assafkip/founder-skills/blob/main/skills/neurodivergent-founder/SKILL.md): small choices, low-pressure feedback, and gradual commitment; no adoption of clinical claims.
- [ravila4/claude-adhd-skills](https://github.com/ravila4/claude-adhd-skills): reviewed daily-journal, nudge, obsidian-vault, and test-driven-development. The useful interface themes are continuity, visible context, and a deliberate exit. Vault operations and TDD are not evidence about game aesthetics.

## Verification of this implementation

The production UI bundle was rendered through a local test bridge at normal (640 × 700 CSS pixels) and compact (382 × 563 CSS pixels) viewport sizes. Thirteen rendered cases covered all four games, light/dark appearance, quiet colors, and a revealed tile. Every measured document fit its viewport without scrolling. Sampled text contrast was at least 5.28:1, and controls used a 44 px CSS minimum (computed values varied by less than 0.002 px because of browser scaling).

The browser checks also covered a wrong sequence answer, puzzle completion, Escape, a Sudoku conflict and valid entry, persistent focus after keypad entry, quiet-color selection, focus surviving the memory mismatch timer, and reduced motion (computed transition duration 0s). This is implementation verification, not a clinical outcome or user-preference study.
