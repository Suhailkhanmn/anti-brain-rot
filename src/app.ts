import { gameForEstimate, gameKinds, makeLights, makeMath, makePairs, makeSequence, makeSudoku, memoryDeck, sudokuCandidates, toggleLights, type GameKind, type MathPuzzle, type PairPuzzle, type SequencePuzzle, type SudokuPuzzle } from "./games";
import { themes, parseThemeSelection, type ThemeSelection } from "./themes";
import { makeThought } from "./thoughts";
import { answerQuiz, drawQuiz, parseQuizDeck, questionForRound, type ChoiceIndex, type QuizDeck, type QuizDraw, type QuizQuestion } from "./quiz";
import { parseGameKind, parseGameMode, parseRound, type GameMode, type RoundState } from "./round-state";
import { inputLabel, parseWorkUpdate, workLabel, type CompletionNotice, type GameUpdate, type InputNotice } from "./work-state";
import { localDay, parseStreak, recentDays, recordDay, streakSummary, type StreakLedger, type StreakSummary } from "./streaks";

type NativeMessage = { action: "dismiss" | "ready" | "error" | "fullscreen" | "escape" | "acknowledge-ready" | "return-ready" | "ready-visible" | "answer-questions" | "input-visible" | "open-source" | "toggle-video"; detail?: string; session?: string; turn?: string };
type NativeWindow = Window & { webkit?: { messageHandlers: { interlude: { postMessage: (message: NativeMessage) => void } } }; interlude?: { update: (update: GameUpdate) => void; setFullscreen: (active: boolean) => void; setDisplayMode: (mode: "single" | "companion") => void; setVideoVisible: (visible: boolean) => void; setSurfaceVisible: (visible: boolean) => void } };
type RecoveryScreen = { title: string; description: string; actionLabel: string; action: () => void; backLabel: string; back: () => void };
type StoredValue<T> = { key: string; label: string; parse: (raw: string | null) => T; accept: (value: T) => void; resetLabel: string; reset: () => void; back: () => void };
type Preference<T> = { key: string; label: string; parse: (raw: string | null) => T; fresh: T; encode: (value: T) => string; apply: (value: T) => void; resetLabel: string; next: () => void };
type StorageChange = { key: string; value: string };
type RoundCreation = { round: RoundState; deck: QuizDeck | null };
type ColorMode = "playful" | "quiet";
const nativeWindow: NativeWindow = window as NativeWindow;
const root: HTMLElement = document.querySelector<HTMLElement>("#app")!;
let workUpdate: GameUpdate | null = null;
let initialization: "checking" | "ready" = "checking";
let readinessAnnounced: boolean = false;
let recovery: RecoveryScreen | null = null;
let round: RoundState | null = null;
let quizDeck: QuizDeck = parseQuizDeck(null);
let videoVisible: boolean = true;
let surfaceVisible: boolean = false;
let receiptedReady: string | null = null;
let receiptedInput: string | null = null;
let announcedInput: string | null = null;
let displayMode: "single" | "companion" = "single";
let revealed: number[] = [];
let selected: number | null = null;
let mismatchTimer: ReturnType<typeof setTimeout> | null = null;
let generation: number = 0;
let lastStorageError: string | null = null;
let colorMode: ColorMode = "playful";
let dismissedReady: string | null = null;
let announcedReady: string | null = null;
let selectedTheme: ThemeSelection = "system";
let fullscreenActive: boolean = false;
let gameMode: GameMode = "quiz";
let streak: StreakLedger | null = null;
let streakError: string | null = null;
let pendingDays: string[] = [];
const gameNames: Record<GameKind, string> = { quiz: "Quiz", sequence: "Number patterns", math: "Mental Math", pairs: "Number pairs", memory: "Memory", lights: "Lights out", sudoku: "Mini Sudoku", thought: "Strange questions" };

function restoreStreak(): void {
  try { streak = parseStreak(localStorage.getItem("interlude.streak")); streakError = null; }
  catch (error: unknown) { streak = null; streakError = "Your streak couldn’t be read on this Mac."; native({ action: "error", detail: error instanceof Error ? error.message : streakError }); }
}

function saveStreak(day: string): void {
  if (streak === null) return;
  pendingDays = [...new Set([...pendingDays, day])].sort();
  try {
    const next: StreakLedger = pendingDays.reduce((ledger: StreakLedger, completedDay: string): StreakLedger => recordDay(ledger, completedDay), streak);
    localStorage.setItem("interlude.streak", JSON.stringify(next));
    streak = next;
    pendingDays = [];
    streakError = null;
  } catch (error: unknown) { streakError = "Your streak couldn’t be saved. Retry in Streaks."; native({ action: "error", detail: error instanceof Error ? error.message : streakError }); }
}

function streakLabel(): string {
  if (streak === null || streakError !== null) return "Streak unavailable";
  const summary: StreakSummary = streakSummary(streak, localDay(new Date()));
  return summary.current === 0 ? "Start a streak" : `${summary.current} day${summary.current === 1 ? "" : "s"}`;
}

function syncStreak(): void {
  const control: HTMLButtonElement | null = root.querySelector<HTMLButtonElement>(".streak-button");
  if (control) { control.textContent = streakLabel(); control.setAttribute("aria-label", `${streakLabel()}. View your daily streak.`); }
}

function syncFullscreen(): void {
  const control: HTMLButtonElement | null = document.querySelector<HTMLButtonElement>(".fullscreen-toggle");
  if (control) {
    control.textContent = fullscreenActive ? "Exit full screen" : "Full screen";
    control.setAttribute("aria-pressed", String(fullscreenActive));
  }
}

function syncVideoToggle(): void {
  const control: HTMLButtonElement | null = document.querySelector(".video-toggle");
  if (!control) return;
  control.textContent = videoVisible ? "Hide Brain rot video" : "Show Brain rot video";
  control.setAttribute("aria-pressed", String(videoVisible));
  control.setAttribute("aria-label", videoVisible ? "Hide Brain rot video" : "Show Brain rot video");
}

function reportStorageError(error: unknown): void {
  native({ action: "error", detail: error instanceof Error ? error.message : "Local storage failed." });
}

function showRecovery(screen: RecoveryScreen): void {
  recovery = screen;
  document.querySelector<HTMLDialogElement>("dialog[open]")?.close();
  root.classList.add("recovering");
  const content: HTMLElement = element("main", "theme-recovery", "");
  content.append(element("h1", "title", screen.title), element("p", "description", screen.description), button(screen.actionLabel, "next", screen.action), button(screen.backLabel, "back", screen.back));
  root.replaceChildren(content);
  content.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
}

function clearRecovery(): void {
  recovery = null;
  root.classList.remove("recovering");
}

function backToCodex(): void { native({ action: "dismiss" }); }

function backToActivity(): void {
  clearRecovery();
  if (round !== null) render(); else backToCodex();
}

/** A denied read never offers an overwrite; invalid readable data has an explicit scoped repair. */
function readStored<T>(stored: StoredValue<T>): void {
  let raw: string | null;
  try { raw = localStorage.getItem(stored.key); }
  catch (error: unknown) {
    reportStorageError(error);
    showRecovery({ title: `${stored.label} couldn’t be read.`, description: "Your saved data has not been changed. Retry when storage is available.", actionLabel: "Retry read", action: (): void => readStored(stored), backLabel: round === null ? "Back to Codex" : "Back to current activity", back: stored.back });
    return;
  }
  let value: T;
  try { value = stored.parse(raw); }
  catch (error: unknown) {
    reportStorageError(error);
    showRecovery({ title: `${stored.label} couldn’t load.`, description: "Repair only this saved item to continue. Your other games, preferences and streak will stay.", actionLabel: stored.resetLabel, action: stored.reset, backLabel: round === null ? "Back to Codex" : "Back to current activity", back: stored.back });
    return;
  }
  clearRecovery();
  stored.accept(value);
}

/** Snapshot every owned key before writing; roll back a partial multi-key operation. */
function writeChanges(changes: readonly StorageChange[]): void {
  const previous: (string | null)[] = changes.map((change: StorageChange): string | null => localStorage.getItem(change.key));
  let written: number = 0;
  try {
    for (const change of changes) { localStorage.setItem(change.key, change.value); written += 1; }
  } catch (error: unknown) {
    try {
      for (let index: number = written - 1; index >= 0; index -= 1) {
        const key: string = changes[index]!.key;
        const value: string | null = previous[index]!;
        if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
      }
    } catch (rollbackError: unknown) { throw new Error("Saving failed and the previous values could not all be restored. Retry after storage is available.", { cause: rollbackError }); }
    throw error;
  }
}

function persistChanges(changes: readonly StorageChange[], label: string, accept: () => void, back: () => void): void {
  try { writeChanges(changes); }
  catch (error: unknown) {
    reportStorageError(error);
    showRecovery({ title: `${label} couldn’t be saved.`, description: "Retry when storage is available. The new choice has not been applied.", actionLabel: "Retry saving", action: (): void => persistChanges(changes, label, accept, back), backLabel: round === null ? "Back to Codex" : "Back to current activity", back });
    return;
  }
  clearRecovery();
  accept();
}

function restorePreference<T>(preference: Preference<T>): void {
  const accept: (value: T) => void = (value: T): void => { preference.apply(value); preference.next(); };
  readStored({ key: preference.key, label: preference.label, parse: preference.parse, accept, resetLabel: preference.resetLabel, reset: (): void => persistChanges([{ key: preference.key, value: preference.encode(preference.fresh) }], preference.label, (): void => accept(preference.fresh), backToCodex), back: backToCodex });
}

function restoreQuizDeck(): void {
  restorePreference({ key: "interlude.quizDeck", label: "Your question order", parse: parseQuizDeck, fresh: parseQuizDeck(null), encode: (value: QuizDeck): string => JSON.stringify(value), apply: (value: QuizDeck): void => { quizDeck = value; }, resetLabel: "Reset question order", next: finishInitialization });
}

function finishInitialization(): void {
  initialization = "ready";
  if (!readinessAnnounced) { readinessAnnounced = true; native({ action: "ready" }); }
  if (workUpdate !== null && recovery === null && round === null) openRound();
}

function native(message: NativeMessage): void {
  nativeWindow.webkit?.messageHandlers.interlude.postMessage(message);
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text: string): HTMLElementTagNameMap[K] {
  const node: HTMLElementTagNameMap[K] = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function button(label: string, className: string, action: () => void): HTMLButtonElement {
  const node: HTMLButtonElement = element("button", className, label);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}

function applyTheme(selection: ThemeSelection): void {
  if (selection === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = selection;
}

function restoreTheme(): void {
  restorePreference({ key: "interlude.theme", label: "Your theme", parse: parseThemeSelection, fresh: "system" as ThemeSelection, encode: (value: ThemeSelection): string => value, apply: (value: ThemeSelection): void => { selectedTheme = value; applyTheme(value); }, resetLabel: "Use System theme", next: restoreColorMode });
}

function chooseTheme(selection: ThemeSelection): void {
  persistChanges([{ key: "interlude.theme", value: selection }], "Your theme", (): void => { selectedTheme = selection; applyTheme(selection); render(); }, backToActivity);
}

function themePicker(): HTMLLabelElement {
  const label: HTMLLabelElement = element("label", "theme-picker", "Theme");
  const select: HTMLSelectElement = element("select", "theme-choice", "");
  const system: HTMLOptionElement = element("option", "", "System");
  system.value = "system";
  select.append(system);
  for (const name of ["Dark", "Light", "High contrast"] as const) {
    const group: HTMLOptGroupElement = element("optgroup", "", "");
    group.label = name;
    for (const theme of themes.filter(option => option.group === name)) {
      const option: HTMLOptionElement = element("option", "", theme.label);
      option.value = theme.id;
      group.append(option);
    }
    select.append(group);
  }
  select.value = selectedTheme;
  select.addEventListener("change", (): void => chooseTheme(parseThemeSelection(select.value)));
  label.append(select);
  return label;
}

function parseColorMode(value: string | null): ColorMode {
  if (value !== null && value !== "playful" && value !== "quiet") throw new Error("The saved color preference is invalid.");
  return value === null ? "playful" : value;
}

function restoreColorMode(): void {
  restorePreference({ key: "interlude.colorMode", label: "Your colour preference", parse: parseColorMode, fresh: "playful" as ColorMode, encode: (value: ColorMode): string => value, apply: (value: ColorMode): void => { colorMode = value; document.documentElement.dataset.colors = value; }, resetLabel: "Use standard colours", next: restoreQuizDeck });
}

function toggleColorMode(): void {
  const next: ColorMode = colorMode === "playful" ? "quiet" : "playful";
  persistChanges([{ key: "interlude.colorMode", value: next }], "Your colour preference", (): void => { colorMode = next; document.documentElement.dataset.colors = next; document.querySelector(".tone-toggle")?.setAttribute("aria-pressed", String(next === "quiet")); render(); }, backToActivity);
}

function focusedControl(): string | null {
  const active: Element | null = document.activeElement;
  if (!(active instanceof HTMLElement)) return null;
  const activity: string | null = active.getAttribute("data-activity");
  if (activity !== null && gameKinds.includes(activity as GameKind)) return `[data-activity="${activity}"]`;
  for (const attribute of ["data-card", "data-light", "data-cell", "data-key", "data-choice", "data-pair"]) {
    const value: string | null = active.getAttribute(attribute);
    if (value !== null && /^-?\d+$/.test(value)) return `[${attribute}="${value}"]`;
  }
  for (const name of ["back", "skip", "tone-toggle", "next", "settings-button", "streak-button", "video-toggle", "theme-choice", "fullscreen-toggle", "answer-questions", "keep-playing", "switch-ready"]) if (active.classList.contains(name)) return `.${name}`;
  return null;
}

function restoreFocus(selector: string | null): void {
  if (selector === null) return;
  const control: HTMLElement | null = document.querySelector(selector);
  if (control && !control.hasAttribute("disabled")) control.focus({ preventScroll: true });
}

function save(): void {
  if (!round) return;
  try {
    localStorage.setItem(`interlude.round.${round.kind}`, JSON.stringify(round));
    localStorage.setItem("interlude.activeKind", round.kind);
    lastStorageError = null;
  }
  catch (error: unknown) {
    lastStorageError = "Your puzzle could not be saved on this Mac.";
    native({ action: "error", detail: error instanceof Error ? error.message : "Local storage failed" });
    const status: HTMLElement | null = document.querySelector("#feedback");
    if (status) status.textContent = lastStorageError;
  }
}

function resetRoundInteraction(): void {
  generation += 1;
  if (mismatchTimer !== null) clearTimeout(mismatchTimer);
  mismatchTimer = null;
  revealed = []; selected = null;
}

function makeRound(kind: GameKind): RoundCreation {
  const sudoku: SudokuPuzzle | null = kind === "sudoku" ? makeSudoku() : null;
  const draw: QuizDraw | null = kind === "quiz" ? drawQuiz(quizDeck, Math.random()) : null;
  return { round: { kind, sequence: kind === "sequence" ? makeSequence() : null, memory: kind === "memory" ? memoryDeck() : [], matched: [], lights: kind === "lights" ? makeLights() : [], sudoku, entries: sudoku ? [...sudoku.clues] : [], solved: false, math: kind === "math" ? makeMath(workUpdate?.estimatedSeconds ?? null) : null, pairs: kind === "pairs" ? makePairs() : null, thought: kind === "thought" ? makeThought(round?.thought?.id ?? null) : null, thoughtRevealed: false, quiz: draw?.round ?? null }, deck: draw?.deck ?? null };
}

function applyRound(next: RoundState, mode: GameMode): void {
  resetRoundInteraction();
  round = next; gameMode = mode; lastStorageError = null;
  render();
}

function replaceRound(kind: GameKind, mode: GameMode, back: () => void): void {
  const creation: RoundCreation = makeRound(kind);
  const changes: StorageChange[] = [{ key: `interlude.round.${kind}`, value: JSON.stringify(creation.round) }, { key: "interlude.activeKind", value: kind }, { key: "interlude.activity", value: mode }];
  if (creation.deck !== null) changes.push({ key: "interlude.quizDeck", value: JSON.stringify(creation.deck) });
  persistChanges(changes, "Your new activity", (): void => { if (creation.deck !== null) quizDeck = creation.deck; applyRound(creation.round, mode); }, back);
}

function loadRound(kind: GameKind, mode: GameMode, back: () => void): void {
  readStored({ key: `interlude.round.${kind}`, label: `Your saved ${gameNames[kind]}`, parse: (raw: string | null): RoundState | null => parseRound(raw, kind), accept: (saved: RoundState | null): void => {
    if (saved === null) { replaceRound(kind, mode, back); return; }
    persistChanges([{ key: "interlude.activeKind", value: kind }, { key: "interlude.activity", value: mode }], "Your activity choice", (): void => applyRound(saved, mode), back);
  }, resetLabel: `Start fresh ${gameNames[kind]}`, reset: (): void => replaceRound(kind, mode, back), back });
}

function nextRound(): void {
  if (round === null || recovery !== null) return;
  replaceRound(round.kind, gameMode, backToActivity);
}

function renderQuiz(board: HTMLElement): void {
  if (!round?.quiz) throw new Error("The quiz question is missing.");
  const question: QuizQuestion = questionForRound(round.quiz);
  const answer: ChoiceIndex | null = round.quiz.selected;
  const choices: HTMLElement = element("div", "quiz-choices", "");
  for (const [index, text] of question.choices.entries()) {
    const correct: boolean = answer !== null && index === question.answer;
    const selectedAnswer: boolean = answer === index;
    const choice: HTMLButtonElement = button("", `quiz-choice${correct ? " correct" : ""}${selectedAnswer && !correct ? " incorrect" : ""}`, (): void => {
      if (!round?.quiz || round.quiz.selected !== null) return;
      round.quiz = answerQuiz(round.quiz, index as ChoiceIndex);
      complete();
      document.querySelector<HTMLElement>(".quiz-reveal")?.scrollIntoView({ block: "nearest" });
    });
    choice.disabled = answer !== null;
    choice.dataset.choice = String(index);
    choice.setAttribute("aria-label", `${String.fromCharCode(65 + index)}. ${text}${correct ? ". Correct answer" : selectedAnswer ? ". Your answer" : ""}`);
    choice.append(element("span", "quiz-letter", correct ? "✓" : selectedAnswer ? "×" : String.fromCharCode(65 + index)), element("span", "quiz-option-copy", text));
    choices.append(choice);
  }
  board.append(choices);
  if (answer === null) { feedback("Take a guess. The reveal is half the fun."); return; }
  const result: HTMLElement = element("div", "quiz-reveal", "");
  result.setAttribute("role", "status");
  result.append(element("p", "quiz-verdict", answer === question.answer ? "That’s the one." : `Plot twist: it’s ${String.fromCharCode(65 + question.answer)}.`), element("p", "quiz-explanation", question.explanation), button(`${question.source.title} ↗`, "quiz-source", (): void => native({ action: "open-source", detail: question.source.url })), button("Next question →", "next", nextRound));
  board.append(result);
  feedback(streakError ?? (streak === null ? "Answer saved. Your streak is unavailable." : "Answered. That counts toward today’s streak."));
}

function openRound(): void {
  restorePreference({ key: "interlude.activity", label: "Your activity choice", parse: parseGameMode, fresh: "quiz" as GameMode, encode: (value: GameMode): string => value, apply: (value: GameMode): void => { gameMode = value; }, resetLabel: "Use Quiz", next: (): void => {
    if (gameMode !== "auto") { loadRound(gameMode, gameMode, backToCodex); return; }
    restorePreference({ key: "interlude.activeKind", label: "Your last activity", parse: (raw: string | null): GameKind | null => raw === null ? null : parseGameKind(raw), fresh: "quiz" as GameKind | null, encode: (value: GameKind | null): string => value ?? "quiz", apply: (value: GameKind | null): void => { const kind: GameKind = value ?? gameForEstimate(workUpdate?.estimatedSeconds ?? null, null); loadRound(kind, "auto", backToCodex); }, resetLabel: "Use saved Quiz", next: (): void => {} });
  } });
}

function complete(): void {
  if (!round || round.solved) return;
  round.solved = true;
  saveStreak(localDay(new Date()));
  save();
  render();
  document.querySelector<HTMLButtonElement>(".next")?.focus();
}

function feedback(message: string): void {
  const target: HTMLElement | null = document.querySelector("#feedback");
  if (target) target.textContent = message;
}

function estimateText(): string {
  const seconds: number | null = workUpdate?.estimatedSeconds ?? null;
  if (seconds === null) return "";
  if (seconds < 120) return `~${Math.max(10, Math.round(seconds / 10) * 10)} sec`;
  return `~${Math.max(1, Math.round(seconds / 60))} min`;
}

function syncWorkState(): void {
  const finished: boolean = workUpdate?.status === "ready";
  const completionNotice: CompletionNotice | null = workUpdate?.notice ?? null;
  const pendingCount: number = workUpdate?.pendingCount ?? 0;
  const readyKey: string | null = completionNotice === null ? null : `${completionNotice.session}:${completionNotice.turn}`;
  const label: HTMLElement | null = document.querySelector(".work-label");
  if (label) label.textContent = workUpdate?.inputNotice ? inputLabel(workUpdate.inputNotice, workUpdate.inputCount) : workLabel(workUpdate?.status ?? "idle");
  const workStatus: HTMLElement | null = document.querySelector(".work-status");
  if (workStatus) workStatus.dataset.status = workUpdate?.status ?? "idle";
  document.querySelector(".work-status")?.classList.toggle("finished", finished);
  const estimate: HTMLElement | null = document.querySelector(".estimate");
  if (estimate) estimate.textContent = estimateText();
  const switchButton: HTMLButtonElement | null = document.querySelector(".switch-ready");
  if (switchButton) switchButton.textContent = displayMode === "companion" ? "View in Codex" : "Switch to Codex";
  const prompt: HTMLElement | null = document.querySelector(".ready-prompt");
  if (!prompt) return;
  const title: HTMLElement | null = prompt.querySelector(".ready-title");
  if (title) title.textContent = pendingCount > 1 ? `${pendingCount} tasks are ready` : finished ? "Codex is ready" : "A task is ready";
  const show: boolean = finished && readyKey !== null && dismissedReady !== readyKey;
  prompt.hidden = !show;
  if (show && announcedReady !== readyKey) {
    prompt.classList.add("arrived");
    announcedReady = readyKey;
  }
  if (show && surfaceVisible && receiptedReady !== readyKey && completionNotice !== null) {
    receiptedReady = readyKey;
    native({ action: "ready-visible", session: completionNotice.session, turn: completionNotice.turn });
  }
  syncInputNotice();
  const slot: HTMLElement | null = document.querySelector(".ready-slot");
  if (slot) slot.hidden = !show && workUpdate?.inputNotice == null;
}

function syncInputNotice(): void {
  const notice: InputNotice | null = workUpdate?.inputNotice ?? null;
  const prompt: HTMLElement | null = document.querySelector(".question-prompt");
  if (!prompt) return;
  prompt.hidden = notice === null;
  if (notice === null) { receiptedInput = null; announcedInput = null; return; }
  const title: HTMLElement | null = prompt.querySelector(".question-title");
  if (title) title.textContent = inputLabel(notice, workUpdate?.inputCount ?? 0);
  const action: HTMLElement | null = prompt.querySelector(".answer-questions");
  if (action) action.textContent = notice.kind === "approval" ? "Review in Codex" : "Answer in Codex";
  const key: string = `${notice.session}:${notice.turn}:${notice.kind}`;
  if (announcedInput !== key) { prompt.classList.add("arrived"); announcedInput = key; }
  if (surfaceVisible && receiptedInput !== key) {
    receiptedInput = key;
    native({ action: "input-visible", session: notice.session, turn: notice.turn });
  }
}

function answerQuestions(): void {
  const notice: InputNotice | null = workUpdate?.inputNotice ?? null;
  if (notice === null) return;
  native({ action: "answer-questions", session: notice.session, turn: notice.turn });
}

function questionsPrompt(): HTMLElement {
  const prompt: HTMLElement = element("aside", "work-notice question-prompt", "");
  prompt.hidden = true;
  const copy: HTMLElement = element("div", "ready-copy", "");
  copy.setAttribute("role", "status");
  copy.setAttribute("aria-live", "polite");
  copy.append(element("p", "ready-title question-title", "Codex has questions"));
  prompt.append(copy, button("Answer in Codex", "switch-ready answer-questions", answerQuestions));
  return prompt;
}

function keepPlaying(): void {
  const completionNotice: CompletionNotice | null = workUpdate?.notice ?? null;
  if (completionNotice === null) return;
  dismissedReady = `${completionNotice.session}:${completionNotice.turn}`;
  native({ action: "acknowledge-ready", session: completionNotice.session, turn: completionNotice.turn });
  syncWorkState();
  const control: HTMLButtonElement | null = selected === null ? document.querySelector(".board button:not(:disabled)") : document.querySelector(`[data-cell="${selected}"]`);
  control?.focus({ preventScroll: true });
}

function switchFromReady(): void {
  const notice: CompletionNotice | null = workUpdate?.notice ?? null;
  if (notice === null) { native({ action: "dismiss" }); return; }
  native({ action: "return-ready", session: notice.session, turn: notice.turn });
}

function readyPrompt(): HTMLElement {
  const slot: HTMLElement = element("div", "ready-slot", "");
  slot.hidden = true;
  const prompt: HTMLElement = element("aside", "work-notice ready-prompt", "");
  prompt.hidden = true;
  const copy: HTMLElement = element("div", "ready-copy", "");
  copy.setAttribute("role", "status");
  copy.setAttribute("aria-live", "polite");
  copy.append(element("p", "ready-title", "Codex is ready"));
  const actions: HTMLElement = element("div", "ready-actions", "");
  actions.append(button("Keep playing", "keep-playing", keepPlaying), button("Switch to Codex", "switch-ready", switchFromReady));
  prompt.append(copy, actions);
  slot.append(prompt, questionsPrompt());
  return slot;
}

function renderSequence(board: HTMLElement): void {
  const puzzle: SequencePuzzle | null | undefined = round?.sequence;
  if (!puzzle) throw new Error("The sequence puzzle is missing.");
  const line: HTMLElement = element("div", "sequence", "");
  line.setAttribute("aria-label", `Sequence: ${puzzle.values.join(", ")}, what comes next?`);
  for (const value of puzzle.values) line.append(element("span", "sequence-number", String(value)));
  line.append(element("span", "sequence-number missing", "?"));
  board.append(line);
  const choices: HTMLElement = element("div", "choices", "");
  for (const value of puzzle.choices) {
    const choice: HTMLButtonElement = button(String(value), "choice", (): void => {
      if (value === puzzle.answer) complete();
      else {
        choice.classList.add("incorrect");
        choice.disabled = true;
        choice.setAttribute("aria-label", `${value}, does not fit the pattern`);
        const marker: HTMLElement = element("span", "answer-mark", "×");
        marker.setAttribute("aria-hidden", "true");
        choice.append(marker);
        feedback("Try the gaps between the numbers.");
        choices.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
      }
    });
    choice.dataset.choice = String(value);
    choices.append(choice);
  }
  board.append(choices);
}

const memoryShapes: string[] = ["◯", "△", "◇", "+", "≋", "✳"];
const memoryNames: string[] = ["circle", "triangle", "diamond", "cross", "waves", "star"];

function flipCard(index: number): void {
  if (!round || revealed.length === 2 || round.matched.includes(index) || revealed.includes(index)) return;
  revealed.push(index);
  if (revealed.length === 2) {
    if (round.memory[revealed[0]!] === round.memory[revealed[1]!]) {
      round.matched.push(...revealed);
      revealed = [];
      if (round.matched.length === round.memory.length) { complete(); return; }
      save();
    } else {
      const captured: number = generation;
      mismatchTimer = setTimeout((): void => { if (captured !== generation) return; revealed = []; render(); }, 1000);
    }
  }
  render();
  const selectedCard: HTMLButtonElement | null = document.querySelector(`[data-card="${index}"]`);
  if (selectedCard && !selectedCard.disabled) selectedCard.focus({ preventScroll: true });
  else document.querySelector<HTMLButtonElement>("[data-card]:not(:disabled)")?.focus({ preventScroll: true });
}

function renderMemory(board: HTMLElement): void {
  if (!round) return;
  const grid: HTMLElement = element("div", "memory-grid", "");
  for (const [index, value] of round.memory.entries()) {
    const matched: boolean = round.matched.includes(index);
    const visible: boolean = matched || revealed.includes(index);
    const card: HTMLButtonElement = button(visible ? memoryShapes[value]! : "", `memory-card${visible ? " revealed" : ""}${matched ? " matched" : ""}`, (): void => flipCard(index));
    card.dataset.card = String(index);
    card.dataset.shape = String(value);
    card.setAttribute("aria-label", visible ? `Card ${index + 1}, ${memoryNames[value]}, ${matched ? "matched" : "revealed"}` : `Reveal card ${index + 1}`);
    card.setAttribute("aria-pressed", String(visible));
    if (matched) card.disabled = true;
    grid.append(card);
  }
  board.append(grid);
  const progress: HTMLElement = element("div", "pair-progress", "");
  progress.setAttribute("aria-hidden", "true");
  for (let index: number = 0; index < 6; index += 1) progress.append(element("span", `pair-dot${index < round.matched.length / 2 ? " found" : ""}`, index < round.matched.length / 2 ? "✓" : ""));
  board.append(progress);
  feedback(`${round.matched.length / 2} of 6 pairs found`);
}

function renderLights(board: HTMLElement): void {
  if (!round) return;
  const grid: HTMLElement = element("div", "lights-grid", "");
  for (const [index, on] of round.lights.entries()) {
    const light: HTMLButtonElement = button("", `light${on ? " on" : ""}`, (): void => {
      if (!round) return;
      round.lights = toggleLights(round.lights, index);
      if (round.lights.every((value: boolean): boolean => !value)) complete();
      else { save(); render(); document.querySelector<HTMLButtonElement>(`[data-light="${index}"]`)?.focus(); }
    });
    light.dataset.light = String(index);
    light.setAttribute("aria-label", `Row ${Math.floor(index / 3) + 1}, column ${index % 3 + 1}, ${on ? "on" : "off"}`);
    light.setAttribute("aria-pressed", String(on));
    grid.append(light);
  }
  board.append(grid);
  const remaining: number = round.lights.filter(Boolean).length;
  feedback(`${remaining} ${remaining === 1 ? "light" : "lights"} still on`);
}

function enterSudoku(value: number): void {
  if (!round?.sudoku || selected === null || round.sudoku.clues[selected]) return;
  if (value && !sudokuCandidates(round.entries, selected).includes(value)) {
    feedback(`${value} is already in this row, column, or box.`);
    return;
  }
  round.entries[selected] = value;
  if (round.entries.every((entry: number, index: number): boolean => entry === round!.sudoku!.solution[index])) complete();
  else { save(); render(); document.querySelector<HTMLButtonElement>(`[data-cell="${selected}"]`)?.focus({ preventScroll: true }); }
}

function renderSudoku(board: HTMLElement): void {
  if (!round?.sudoku) return;
  const grid: HTMLElement = element("div", "sudoku-grid", "");
  for (const [index, value] of round.entries.entries()) {
    const fixed: boolean = Boolean(round.sudoku.clues[index]);
    const cell: HTMLButtonElement = button(value ? String(value) : "", `sudoku-cell${fixed ? " fixed" : ""}${selected === index ? " selected" : ""}`, (): void => { selected = index; render(); document.querySelector<HTMLButtonElement>(`[data-cell="${index}"]`)?.focus(); });
    cell.dataset.cell = String(index);
    cell.disabled = fixed;
    cell.setAttribute("aria-label", `Row ${Math.floor(index / 4) + 1}, column ${index % 4 + 1}, ${value || "empty"}${fixed ? ", given" : ""}`);
    cell.setAttribute("aria-pressed", String(selected === index));
    grid.append(cell);
  }
  board.append(grid);
  const keypad: HTMLElement = element("div", "keypad", "");
  for (const value of [1, 2, 3, 4, 0]) {
    const key: HTMLButtonElement = button(value ? String(value) : "⌫", "number-key", (): void => enterSudoku(value));
    key.setAttribute("aria-label", value ? `Enter ${value}` : "Clear selected cell");
    key.dataset.key = String(value);
    key.disabled = selected === null;
    keypad.append(key);
  }
  board.append(keypad);
  const remaining: number = round.entries.filter((entry: number): boolean => entry === 0).length;
  feedback(selected === null ? "Choose an empty square, then a number." : `${remaining} squares left · keys 1–4 also work`);
}

function renderMath(board: HTMLElement): void {
  const puzzle: MathPuzzle | null | undefined = round?.math;
  if (!puzzle) throw new Error("The maths puzzle is missing.");
  board.append(element("div", "math-expression", puzzle.expression));
  const choices: HTMLElement = element("div", "choices", "");
  for (const value of puzzle.choices) {
    const choice: HTMLButtonElement = button(String(value), "choice", (): void => {
      if (value === puzzle.answer) complete();
      else { choice.classList.add("incorrect"); choice.disabled = true; feedback("Not quite. Have another look."); choices.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus(); }
    });
    choice.dataset.choice = String(value);
    choices.append(choice);
  }
  board.append(choices);
}

function renderPairs(board: HTMLElement): void {
  if (!round?.pairs) throw new Error("The number-pair puzzle is missing.");
  const grid: HTMLElement = element("div", "number-pairs", "");
  for (const [index, value] of round.pairs.values.entries()) {
    const control: HTMLButtonElement = button(String(value), `pair-number${round.entries.includes(index) ? " selected" : ""}`, (): void => {
      if (!round?.pairs) return;
      if (round.entries.includes(index)) round.entries = round.entries.filter((entry: number): boolean => entry !== index);
      else { if (round.entries.length === 2) round.entries = []; round.entries.push(index); }
      const sum: number = round.entries.reduce((total: number, entry: number): number => total + round!.pairs!.values[entry]!, 0);
      if (round.entries.length === 2 && sum === round.pairs.target) { complete(); return; }
      save(); render();
    });
    control.dataset.pair = String(index);
    control.setAttribute("aria-pressed", String(round.entries.includes(index)));
    grid.append(control);
  }
  board.append(grid);
  const sum: number = round.entries.reduce((total: number, entry: number): number => total + round!.pairs!.values[entry]!, 0);
  feedback(round.entries.length === 2 ? `Those make ${sum}. Try another pair.` : round.entries.length === 1 ? `${sum} + ? = ${round.pairs.target}` : "Choose any two numbers.");
}

function renderThought(board: HTMLElement): void {
  if (!round?.thought) throw new Error("The thought question is missing.");
  board.append(element("p", "thought-question", round.thought.question));
  if (round.thoughtRevealed) {
    const angle: HTMLElement = element("div", "thought-angle", "");
    angle.append(element("p", "eyebrow", "One angle"), element("p", "", round.thought.angle));
    board.append(angle);
    board.append(button(round.solved ? "Another question" : "Thought it through", "next", round.solved ? nextRound : complete));
  } else board.append(button("Show a different angle", "thought-reveal", (): void => { if (!round) return; round.thoughtRevealed = true; save(); render(); }));
}

function openSheet(title: string): HTMLDialogElement {
  document.querySelector<HTMLDialogElement>("dialog[open]")?.close();
  const opener: Element | null = document.activeElement;
  const openerSelector: string | null = focusedControl();
  const sheet: HTMLDialogElement = element("dialog", "sheet", "");
  const header: HTMLElement = element("div", "sheet-header", "");
  const heading: HTMLElement = element("h2", "sheet-title", title);
  heading.id = "sheet-title";
  const close: HTMLButtonElement = button("×", "sheet-close", (): void => sheet.close());
  close.setAttribute("aria-label", `Close ${title.toLowerCase()}`);
  header.append(heading, close);
  sheet.append(header);
  sheet.setAttribute("aria-labelledby", heading.id);
  sheet.addEventListener("close", (): void => { sheet.remove(); if (openerSelector !== null) restoreFocus(openerSelector); else if (opener instanceof HTMLButtonElement && opener.isConnected) opener.focus(); else restoreFocus(".settings-button"); });
  sheet.addEventListener("click", (event: MouseEvent): void => { if (event.target === sheet) { const box: DOMRect = sheet.getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) sheet.close(); } });
  document.body.append(sheet);
  return sheet;
}

function showSettings(): void {
  const sheet: HTMLDialogElement = openSheet("Settings");
  const settings: HTMLElement = element("div", "settings-list", "");
  settings.append(themePicker());
  const tone: HTMLButtonElement = button("Quiet colours", "tone-toggle settings-row", toggleColorMode);
  tone.setAttribute("aria-pressed", String(colorMode === "quiet"));
  const full: HTMLButtonElement = button("Full screen", "fullscreen-toggle settings-row", (): void => native({ action: "fullscreen" }));
  settings.append(tone, full, button("More games", "settings-row", (): void => { sheet.close(); showGames(); }));
  sheet.append(settings);
  sheet.showModal();
  syncFullscreen();
}

function showStreak(): void {
  const sheet: HTMLDialogElement = openSheet("Your streak");
  if (streak === null || streakError !== null) {
    sheet.append(element("p", "sheet-description", streakError ?? "Your streak is unavailable."));
    sheet.append(button(pendingDays.length === 0 ? "Try again" : "Retry saving", "next", (): void => {
      if (pendingDays.length > 0) saveStreak(pendingDays[0]!); else restoreStreak();
      syncStreak(); sheet.close(); showStreak();
    }));
  } else {
    const today: string = localDay(new Date());
    const summary: StreakSummary = streakSummary(streak, today);
    sheet.append(element("p", "streak-total", `${summary.current} day${summary.current === 1 ? "" : "s"}`));
    sheet.append(element("p", "sheet-description", summary.completedToday ? "You showed up today." : "One puzzle. One day at a time."));
    const week: HTMLElement = element("div", "streak-week", "");
    for (const day of recentDays(today)) {
      const done: boolean = streak.days.includes(day);
      const cell: HTMLElement = element("div", `streak-day${done ? " done" : ""}${day === today ? " today" : ""}`, "");
      const date: Date = new Date(`${day}T12:00:00Z`);
      cell.append(element("span", "day-name", new Intl.DateTimeFormat(undefined, { weekday: "narrow", timeZone: "UTC" }).format(date)), element("span", "day-mark", done ? "✓" : "·"));
      cell.setAttribute("aria-label", `${day}, ${done ? "completed" : "not completed"}`);
      week.append(cell);
    }
    sheet.append(week, element("p", "streak-best", `Best: ${summary.best} day${summary.best === 1 ? "" : "s"}`), element("p", "sheet-description", "Answer a quiz, finish a puzzle, or reflect on a strange question to count today. Your streak stays on this Mac."));
  }
  sheet.showModal();
}

function chooseGame(mode: GameMode): void {
  if (recovery !== null) return;
  const kind: GameKind = mode === "auto" ? gameForEstimate(workUpdate?.estimatedSeconds ?? null, round?.kind ?? null) : mode;
  if (round?.kind === kind) {
    persistChanges([{ key: "interlude.activity", value: mode }], "Your activity choice", (): void => { gameMode = mode; }, backToActivity);
    return;
  }
  loadRound(kind, mode, backToActivity);
}

function activityNavigation(): HTMLElement {
  const nav: HTMLElement = element("nav", "activity-nav", "");
  nav.setAttribute("aria-label", "Activities");
  for (const [kind, name] of [["quiz", "Quiz"], ["math", "Mental Math"], ["sudoku", "Sudoku"]] as const) {
    const active: boolean = round?.kind === kind;
    const tab: HTMLButtonElement = button(name, `activity-tab${active ? " active" : ""}`, (): void => chooseGame(kind));
    tab.setAttribute("aria-current", active ? "page" : "false");
    tab.dataset.activity = kind;
    nav.append(tab);
  }
  return nav;
}

function showGames(): void {
  const sheet: HTMLDialogElement = openSheet("Play something");
  const choices: HTMLElement = element("div", "game-list", "");
  for (const mode of ["auto", ...gameKinds] as const) {
    const control: HTMLButtonElement = button(mode === "auto" ? "Surprise me" : gameNames[mode], "game-option", (): void => { sheet.close(); chooseGame(mode); });
    control.setAttribute("aria-pressed", String(gameMode === mode));
    choices.append(control);
  }
  sheet.append(choices);
  sheet.showModal();
}

function render(): void {
  if (!round || recovery !== null) return;
  const focus: string | null = focusedControl();
  root.replaceChildren();
  const header: HTMLElement = element("header", "header", "");
  const brand: HTMLElement = element("div", "brand", "Anti Brain Rot");
  const actions: HTMLElement = element("div", "header-actions", "");
  const streakButton: HTMLButtonElement = button(streakLabel(), "streak-button", showStreak);
  const settings: HTMLButtonElement = button("", "settings-button", showSettings);
  settings.setAttribute("aria-label", "Settings");
  settings.title = "Settings";
  settings.innerHTML = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2" fill="var(--bg)"/><circle cx="15" cy="12" r="2" fill="var(--bg)"/><circle cx="9" cy="18" r="2" fill="var(--bg)"/></svg>';
  const back: HTMLButtonElement = button("Codex ↗", "back", (): void => native({ action: "dismiss" }));
  back.setAttribute("aria-label", "Back to Codex");
  actions.append(streakButton, button("Hide Brain rot video", "video-toggle", (): void => native({ action: "toggle-video" })), settings, back);
  header.append(brand, actions);
  root.append(header);
  const strip: HTMLElement = element("div", "work-strip", "");
  const status: HTMLElement = element("p", "work-status", "");
  const dot: HTMLElement = element("span", "status-dot", "");
  dot.setAttribute("aria-hidden", "true");
  status.append(dot, element("span", "work-label", "Codex is working"));
  strip.append(status, element("p", "estimate", estimateText()));
  root.append(strip);
  const main: HTMLElement = element("main", "main", "");
  const titles: Record<GameKind, string> = { quiz: round.quiz ? questionForRound(round.quiz).title : "Take a guess.", sequence: "Find the next number.", memory: "Find the pairs.", lights: "Turn every light off.", sudoku: "Fill the little grid.", math: "A little mental maths.", pairs: `Make ${round.pairs?.target ?? "the target"}.`, thought: "A strange question." };
  const descriptions: Record<GameKind, string> = { quiz: round.quiz ? questionForRound(round.quiz).setup : "", sequence: "Spot the pattern.", memory: "Flip two tiles. Match the shapes.", lights: "A tap flips its tile and the four beside it.", sudoku: "Use 1–4 in each row, column, and box.", math: "Think it through. Choose an answer.", pairs: "Two numbers. One target.", thought: "No single right answer. Go somewhere unexpected." };
  const intro: HTMLElement = element("div", "game-intro", "");
  intro.append(element("span", "eyebrow game-kind", gameNames[round.kind]), element("h1", "title", round.solved && round.kind !== "quiz" ? round.kind === "thought" ? "Keep that thought." : "Nicely done." : titles[round.kind]));
  intro.append(element("p", "description", round.solved && round.kind !== "quiz" ? streakError !== null ? "Complete. Your streak needs a retry." : streak !== null && streakSummary(streak, localDay(new Date())).current > 0 ? `${streakSummary(streak, localDay(new Date())).current} day streak. A little every day.` : "One small moment, well spent." : descriptions[round.kind]));
  intro.append(button(round.kind === "quiz" ? "Skip question →" : "Next →", "skip activity-next", nextRound));
  main.append(intro);
  const board: HTMLElement = element("section", `board ${round.kind}-board`, "");
  board.setAttribute("aria-label", round.solved && round.kind !== "quiz" ? "Puzzle completed" : titles[round.kind]);
  const message: HTMLElement = element("p", "feedback", "");
  message.id = "feedback";
  message.setAttribute("role", "status");
  main.append(board, message, readyPrompt());
  root.append(main);
  if (round.kind === "quiz") {
    main.classList.add("quiz-main");
    intro.remove();
    board.append(intro);
    renderQuiz(board);
  } else if (round.kind === "thought") {
    renderThought(board);
  } else if (round.solved) {
    board.classList.add("solved-board");
    const check: HTMLElement = element("div", "success-mark", "✓");
    check.setAttribute("aria-hidden", "true");
    board.append(check, button("Another puzzle", "next", nextRound));
    if (round.kind === "sequence" && round.sequence) feedback(round.sequence.explanation);
    else if (round.kind === "math" && round.math) feedback(round.math.explanation);
    else feedback(workUpdate?.status === "working" || workUpdate?.status === "attention" ? "You can try another puzzle while Codex continues." : "You can keep playing whenever you like.");
  } else {
    if (round.kind === "sequence") renderSequence(board);
    if (round.kind === "memory") renderMemory(board);
    if (round.kind === "lights") renderLights(board);
    if (round.kind === "sudoku") renderSudoku(board);
    if (round.kind === "math") renderMath(board);
    if (round.kind === "pairs") renderPairs(board);
  }
  if (lastStorageError) feedback(lastStorageError);
  root.append(activityNavigation());
  syncWorkState();
  syncFullscreen();
  syncVideoToggle();
  syncStreak();
  restoreFocus(focus);
}

nativeWindow.interlude = { update(value: unknown): void {
  workUpdate = parseWorkUpdate(value);
  if (workUpdate.status !== "ready") receiptedReady = null;
  if (initialization !== "ready" || recovery !== null) return;
  if (round === null) openRound(); else syncWorkState();
}, setFullscreen(active: boolean): void { if (typeof active !== "boolean") throw new Error("The full-screen state is invalid."); fullscreenActive = active; syncFullscreen(); },
setDisplayMode(mode: "single" | "companion"): void {
  if (mode !== "single" && mode !== "companion") throw new Error("The display mode is invalid.");
  displayMode = mode;
  if (recovery === null) syncWorkState();
}, setVideoVisible(visible: boolean): void { if (typeof visible !== "boolean") throw new Error("The video visibility is invalid."); videoVisible = visible; syncVideoToggle(); },
setSurfaceVisible(visible: boolean): void {
  if (typeof visible !== "boolean") throw new Error("The surface visibility is invalid.");
  surfaceVisible = visible;
  if (!visible) { receiptedReady = null; receiptedInput = null; }
  if (recovery === null) syncWorkState();
} };

document.addEventListener("keydown", (event: KeyboardEvent): void => {
  if (event.target instanceof HTMLSelectElement) return;
  const sheet: HTMLDialogElement | null = document.querySelector<HTMLDialogElement>("dialog[open]");
  if (sheet) { if (event.key === "Escape") { event.preventDefault(); sheet.close(); } return; }
  if (event.key === "Escape") { event.preventDefault(); native({ action: "escape" }); return; }
  if (recovery === null && round?.kind === "sudoku" && !round.solved && /^[1-4]$/.test(event.key)) { event.preventDefault(); enterSudoku(Number(event.key)); }
  if (recovery === null && round?.kind === "sudoku" && !round.solved && ["Backspace", "Delete", "0"].includes(event.key)) { event.preventDefault(); enterSudoku(0); }
});
window.addEventListener("error", (event: ErrorEvent): void => { native({ action: "error", detail: event.message }); showRecovery({ title: "This activity couldn’t load.", description: "Retry loading the saved activity. Your saved data has not been reset.", actionLabel: "Retry loading", action: (): void => { clearRecovery(); if (initialization === "ready") openRound(); else restoreTheme(); }, backLabel: "Back to Codex", back: backToCodex }); });
window.addEventListener("focus", syncStreak);
restoreStreak();
restoreTheme();
