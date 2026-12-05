import { gameForEstimate, gameKinds, makeLights, makeMath, makePairs, makeSequence, makeSudoku, memoryDeck, sudokuCandidates, toggleLights, type GameKind, type MathPuzzle, type PairPuzzle, type SequencePuzzle, type SudokuPuzzle } from "./games";
import { themes, parseThemeSelection, type ThemeSelection } from "./themes";
import { makeThought, type ThoughtQuestion } from "./thoughts";
import { drawFact, type WeirdFact, type FactDraw } from "./facts";
import { localDay, parseStreak, recentDays, recordDay, streakSummary, type StreakLedger, type StreakSummary } from "./streaks";

type NativeMessage = { action: "dismiss" | "ready" | "error" | "fullscreen" | "escape" | "acknowledge-ready" | "ready-visible" | "open-source"; detail?: string; session?: string; turn?: string };
type WorkContext = { session: string; turn: string; seconds: number | null; state: "working" | "waiting" | "finished" };
type CompletionNotice = { session: string; turn: string };
type GameUpdate = { context: WorkContext; notice: CompletionNotice | null; pendingCount: number };
type NativeWindow = Window & { webkit?: { messageHandlers: { interlude: { postMessage: (message: NativeMessage) => void } } }; interlude?: { update: (update: GameUpdate) => void; setFullscreen: (active: boolean) => void; setDisplayMode: (mode: "single" | "companion") => void } };
type RoundState = { kind: GameKind; sequence: SequencePuzzle | null; memory: number[]; matched: number[]; lights: boolean[]; sudoku: SudokuPuzzle | null; entries: number[]; solved: boolean; math: MathPuzzle | null; pairs: PairPuzzle | null; thought: ThoughtQuestion | null; thoughtRevealed: boolean };
type GameMode = "auto" | GameKind;
type ColorMode = "playful" | "quiet";
const nativeWindow: NativeWindow = window as NativeWindow;
const root: HTMLElement = document.querySelector<HTMLElement>("#app")!;
let context: WorkContext = { session: "", turn: "", seconds: null, state: "working" };
let completionNotice: CompletionNotice | null = null;
let pendingCount: number = 0;
let round: RoundState | null = null;
let contentView: "fact" | "game" = "fact";
let fact: WeirdFact | null = null;
let factsSeen: readonly string[] = [];
let factRevealed: boolean = false;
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
let gameMode: GameMode = "auto";
let streak: StreakLedger | null = null;
let streakError: string | null = null;
let pendingDays: string[] = [];
const gameNames: Record<GameKind, string> = { sequence: "Number patterns", math: "Quick maths", pairs: "Number pairs", memory: "Memory", lights: "Lights out", sudoku: "Mini Sudoku", thought: "Strange questions" };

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

function restoreTheme(): "ready" | "needs-reset" {
  try {
    selectedTheme = parseThemeSelection(localStorage.getItem("interlude.theme"));
    applyTheme(selectedTheme);
    return "ready";
  } catch (error: unknown) {
    const detail: string = error instanceof Error ? error.message : "The saved theme could not be read.";
    native({ action: "error", detail });
    const recovery: HTMLElement = element("main", "theme-recovery", "");
    recovery.append(element("h1", "title", "Choose a theme to continue."), element("p", "description", detail), button("Use System theme", "next", (): void => {
      chooseTheme("system");
      root.classList.remove("recovering");
      restoreColorMode();
      native({ action: "ready" });
    }), button("Back to Codex", "back", (): void => native({ action: "dismiss" })));
    root.classList.add("recovering");
    root.replaceChildren(recovery);
    return "needs-reset";
  }
}

function chooseTheme(selection: ThemeSelection): void {
  selectedTheme = selection;
  applyTheme(selection);
  try { localStorage.setItem("interlude.theme", selection); }
  catch (error: unknown) {
    lastStorageError = "Your theme couldn’t be saved on this Mac.";
    native({ action: "error", detail: error instanceof Error ? error.message : "Theme could not be saved" });
  }
  syncWorkState();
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

function restoreColorMode(): void {
  const stored: string | null = localStorage.getItem("interlude.colorMode");
  if (stored !== null && stored !== "playful" && stored !== "quiet") throw new Error("The saved color preference is invalid.");
  colorMode = stored === null ? "playful" : stored;
  document.documentElement.dataset.colors = colorMode;
}

function toggleColorMode(): void {
  colorMode = colorMode === "playful" ? "quiet" : "playful";
  document.documentElement.dataset.colors = colorMode;
  try { localStorage.setItem("interlude.colorMode", colorMode); }
  catch (error: unknown) {
    lastStorageError = "Color preference couldn’t be saved on this Mac.";
    native({ action: "error", detail: error instanceof Error ? error.message : "Color preference could not be saved" });
  }
  document.querySelector(".tone-toggle")?.setAttribute("aria-pressed", String(colorMode === "quiet"));
}

function focusedControl(): string | null {
  const active: Element | null = document.activeElement;
  if (!(active instanceof HTMLButtonElement)) return null;
  for (const attribute of ["data-card", "data-light", "data-cell", "data-key", "data-choice", "data-pair"]) {
    const value: string | null = active.getAttribute(attribute);
    if (value !== null && /^-?\d+$/.test(value)) return `[${attribute}="${value}"]`;
  }
  for (const name of ["back", "skip", "tone-toggle", "next"]) if (active.classList.contains(name)) return `.${name}`;
  return null;
}

function restoreFocus(selector: string | null): void {
  if (selector === null) return;
  const control: HTMLButtonElement | null = document.querySelector(selector);
  if (control && !control.disabled) control.focus({ preventScroll: true });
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

function readSavedRound(kind: GameKind): RoundState | null {
  const raw: string | null = localStorage.getItem(`interlude.round.${kind}`);
  if (raw === null) return null;
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object") throw new Error("Saved puzzle is invalid.");
  const saved: Partial<RoundState> = value;
  if (saved.kind !== kind || typeof saved.solved !== "boolean" || !Array.isArray(saved.entries) || !Array.isArray(saved.memory) || !Array.isArray(saved.matched) || !Array.isArray(saved.lights)) throw new Error("Saved puzzle is incomplete.");
  if (saved.kind === "sequence" && (!saved.sequence || !Array.isArray(saved.sequence.values) || !Array.isArray(saved.sequence.choices) || !Number.isFinite(saved.sequence.answer))) throw new Error("Saved sequence is invalid.");
  if (saved.kind === "memory" && (saved.memory.length !== 12 || saved.matched.some((index: number): boolean => !Number.isInteger(index) || index < 0 || index >= 12))) throw new Error("Saved memory grid is invalid.");
  if (saved.kind === "lights" && (saved.lights.length !== 9 || saved.lights.some((value: boolean): boolean => typeof value !== "boolean"))) throw new Error("Saved lights grid is invalid.");
  if (saved.kind === "sudoku" && (!saved.sudoku || saved.sudoku.clues.length !== 16 || saved.sudoku.solution.length !== 16 || saved.entries.length !== 16 || saved.entries.some((entry: number): boolean => !Number.isInteger(entry) || entry < 0 || entry > 4))) throw new Error("Saved sudoku is invalid.");
  if (saved.kind === "math" && (!saved.math || typeof saved.math.expression !== "string" || typeof saved.math.explanation !== "string" || !Number.isInteger(saved.math.answer) || !Array.isArray(saved.math.choices) || saved.math.choices.length !== 4 || new Set(saved.math.choices).size !== 4 || !saved.math.choices.every(Number.isInteger) || !saved.math.choices.includes(saved.math.answer))) throw new Error("Saved maths puzzle is invalid.");
  if (saved.kind === "pairs" && (!saved.pairs || !Array.isArray(saved.pairs.values) || saved.pairs.values.length !== 6 || !saved.pairs.values.every(Number.isInteger) || !Number.isInteger(saved.pairs.target) || saved.entries.length > 2 || saved.entries.some((entry: number): boolean => !Number.isInteger(entry) || entry < 0 || entry > 5))) throw new Error("Saved number pairs are invalid.");
  if (saved.kind === "thought" && (!saved.thought || typeof saved.thought.id !== "string" || typeof saved.thought.question !== "string" || typeof saved.thought.angle !== "string" || typeof saved.thoughtRevealed !== "boolean")) throw new Error("Saved thought question is invalid.");
  return { ...saved, math: saved.math ?? null, pairs: saved.pairs ?? null, thought: saved.thought ?? null, thoughtRevealed: saved.thoughtRevealed ?? false } as RoundState;
}

function createRound(): void {
  generation += 1;
  if (mismatchTimer) clearTimeout(mismatchTimer);
  revealed = [];
  selected = null;
  const previousThought: string | null = round?.thought?.id ?? null;
  const kind: GameKind = gameMode === "auto" ? gameForEstimate(context.seconds, round?.kind ?? null) : gameMode;
  const sudoku: SudokuPuzzle | null = kind === "sudoku" ? makeSudoku() : null;
  round = { kind, sequence: kind === "sequence" ? makeSequence() : null, memory: kind === "memory" ? memoryDeck() : [], matched: [], lights: kind === "lights" ? makeLights() : [], sudoku, entries: sudoku ? [...sudoku.clues] : [], solved: false, math: kind === "math" ? makeMath(context.seconds) : null, pairs: kind === "pairs" ? makePairs() : null, thought: kind === "thought" ? makeThought(previousThought) : null, thoughtRevealed: false };
  save();
}

function nextRound(): void {
  contentView = "game";
  createRound();
  render();
}

function nextFact(): void {
  const draw: FactDraw = drawFact(factsSeen, Math.random());
  fact = draw.fact;
  factsSeen = draw.seen;
  factRevealed = false;
  contentView = "fact";
  render();
}

function startStreakGame(): void {
  contentView = "game";
  if (!round || round.solved) createRound();
  render();
  document.querySelector<HTMLButtonElement>(".board button")?.focus({ preventScroll: true });
}

function factGameLabel(): string {
  if (streak === null) return "Play a game →";
  const summary: StreakSummary = streakSummary(streak, localDay(new Date()));
  return summary.completedToday ? "Play a little more →" : summary.current > 0 ? "Keep your game streak →" : "Start your game streak →";
}

function renderFact(board: HTMLElement): void {
  if (!fact) throw new Error("The weird fact is missing.");
  board.append(element("h1", "fact-headline", fact.headline));
  if (!factRevealed) {
    const reveal: HTMLButtonElement = button("Reveal more details", "next fact-reveal", (): void => {
      factRevealed = true;
      render();
      document.querySelector<HTMLButtonElement>(".fact-play")?.focus({ preventScroll: true });
    });
    reveal.setAttribute("aria-expanded", "false");
    board.append(reveal);
    return;
  }
  const detail: HTMLElement = element("p", "fact-detail", fact.detail);
  board.append(detail, button(`${fact.source} ↗`, "fact-source", (): void => native({ action: "open-source", detail: fact!.url })));
  const actions: HTMLElement | null = document.querySelector("#feedback");
  if (!actions) throw new Error("The fact action area is missing.");
  actions.className = "fact-actions";
  actions.append(button(factGameLabel(), "next fact-play", startStreakGame));
}

function openRound(): void {
  generation += 1;
  if (mismatchTimer) clearTimeout(mismatchTimer);
  revealed = [];
  selected = null;
  try {
    const activeKind: string | null = localStorage.getItem("interlude.activeKind");
    if (activeKind !== null && !gameKinds.includes(activeKind as GameKind)) throw new Error("The saved puzzle selection is invalid.");
    const storedMode: string | null = localStorage.getItem("interlude.gameMode");
    if (storedMode !== null && storedMode !== "auto" && !gameKinds.includes(storedMode as GameKind)) throw new Error("The saved game preference is invalid.");
    gameMode = storedMode === null ? "auto" : storedMode as GameMode;
    round = readSavedRound((activeKind as GameKind | null) ?? gameForEstimate(context.seconds, null));
  }
  catch (error: unknown) {
    round = null;
    native({ action: "error", detail: error instanceof Error ? error.message : "Saved puzzle failed" });
    root.replaceChildren(element("main", "fatal-error", "Your saved puzzle couldn’t be opened. You can start a fresh one."), button("Start a fresh puzzle", "next", nextRound), button("Back to Codex", "back", (): void => native({ action: "dismiss" })));
    return;
  }
  if (!round || round.solved) createRound();
  if (!fact) nextFact();
  else render();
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
  if (context.state === "finished") return "";
  if (context.seconds === null) return "";
  if (context.seconds < 120) return `~${Math.max(10, Math.round(context.seconds / 10) * 10)} sec`;
  return `~${Math.max(1, Math.round(context.seconds / 60))} min`;
}

function syncWorkState(): void {
  const finished: boolean = context.state === "finished";
  const readyKey: string | null = completionNotice === null ? null : `${completionNotice.session}:${completionNotice.turn}`;
  const label: HTMLElement | null = document.querySelector(".work-label");
  if (label) label.textContent = finished ? "Codex is ready" : context.state === "waiting" ? "Codex needs you" : "Codex is working";
  document.querySelector(".work-status")?.classList.toggle("finished", finished);
  const estimate: HTMLElement | null = document.querySelector(".estimate");
  if (estimate) estimate.textContent = estimateText();
  const switchButton: HTMLButtonElement | null = document.querySelector(".switch-ready");
  if (switchButton) switchButton.textContent = displayMode === "companion" ? "View in Codex" : "Switch to Codex";
  const question: HTMLElement | null = document.querySelector(".ready-question");
  if (question) question.textContent = displayMode === "companion" ? "Ready on your other screen." : "Want to switch back?";
  const prompt: HTMLElement | null = document.querySelector(".ready-prompt");
  if (!prompt) return;
  const title: HTMLElement | null = prompt.querySelector(".ready-title");
  if (title) title.textContent = pendingCount > 1 ? `${pendingCount} tasks are ready` : finished ? "Codex is ready" : "A task is ready";
  const show: boolean = readyKey !== null && dismissedReady !== readyKey;
  prompt.hidden = !show;
  if (show && announcedReady !== readyKey) {
    prompt.classList.add("arrived");
    announcedReady = readyKey;
    if (completionNotice !== null) native({ action: "ready-visible", session: completionNotice.session, turn: completionNotice.turn });
  }
}

function keepPlaying(): void {
  if (completionNotice === null) return;
  dismissedReady = `${completionNotice.session}:${completionNotice.turn}`;
  native({ action: "acknowledge-ready", session: completionNotice.session, turn: completionNotice.turn });
  syncWorkState();
  const control: HTMLButtonElement | null = selected === null ? document.querySelector(".board button:not(:disabled)") : document.querySelector(`[data-cell="${selected}"]`);
  control?.focus({ preventScroll: true });
}

function readyPrompt(): HTMLElement {
  const slot: HTMLElement = element("div", "ready-slot", "");
  const prompt: HTMLElement = element("aside", "ready-prompt", "");
  prompt.hidden = true;
  const copy: HTMLElement = element("div", "ready-copy", "");
  copy.setAttribute("role", "status");
  copy.setAttribute("aria-live", "polite");
  copy.append(element("p", "ready-title", "Codex is ready"), element("p", "ready-question", "Want to switch back?"));
  const actions: HTMLElement = element("div", "ready-actions", "");
  actions.append(button("Keep playing", "keep-playing", keepPlaying), button("Switch to Codex", "switch-ready", (): void => native({ action: "dismiss" })));
  prompt.append(copy, actions);
  slot.append(prompt);
  return slot;
}

function validateContext(value: unknown): WorkContext {
  if (!value || typeof value !== "object") throw new Error("The Codex work signal is missing.");
  const input: Partial<WorkContext> = value;
  if (typeof input.session !== "string" || typeof input.turn !== "string" || !["working", "waiting", "finished"].includes(String(input.state)) || !(input.seconds === null || (typeof input.seconds === "number" && Number.isInteger(input.seconds) && input.seconds >= 5 && input.seconds <= 14400))) throw new Error("The Codex work signal has an invalid duration or state.");
  return input as WorkContext;
}

function validateUpdate(value: unknown): GameUpdate {
  if (!value || typeof value !== "object") throw new Error("The Codex update is missing.");
  const input: Partial<GameUpdate> = value;
  const next: WorkContext = validateContext(input.context);
  if (typeof input.pendingCount !== "number" || !Number.isInteger(input.pendingCount) || input.pendingCount < 0) throw new Error("The completion count is invalid.");
  if (input.notice !== null && (!input.notice || typeof input.notice !== "object" || typeof input.notice.session !== "string" || typeof input.notice.turn !== "string")) throw new Error("The completion notice is invalid.");
  if ((input.notice === null) !== (input.pendingCount === 0)) throw new Error("The completion notice and count disagree.");
  return { context: next, notice: input.notice, pendingCount: input.pendingCount };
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
      save();
      if (round.matched.length === round.memory.length) { complete(); return; }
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
      save();
      if (round.lights.every((value: boolean): boolean => !value)) complete();
      else { render(); document.querySelector<HTMLButtonElement>(`[data-light="${index}"]`)?.focus(); }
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
  save();
  if (round.entries.every((entry: number, index: number): boolean => entry === round!.sudoku!.solution[index])) complete();
  else { render(); document.querySelector<HTMLButtonElement>(`[data-cell="${selected}"]`)?.focus({ preventScroll: true }); }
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
  const sheet: HTMLDialogElement = element("dialog", "sheet", "");
  const header: HTMLElement = element("div", "sheet-header", "");
  const heading: HTMLElement = element("h2", "sheet-title", title);
  heading.id = "sheet-title";
  const close: HTMLButtonElement = button("×", "sheet-close", (): void => sheet.close());
  close.setAttribute("aria-label", `Close ${title.toLowerCase()}`);
  header.append(heading, close);
  sheet.append(header);
  sheet.setAttribute("aria-labelledby", heading.id);
  sheet.addEventListener("close", (): void => { sheet.remove(); if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); });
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
  settings.append(tone, full);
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
    sheet.append(week, element("p", "streak-best", `Best: ${summary.best} day${summary.best === 1 ? "" : "s"}`), element("p", "sheet-description", "Finish a puzzle or reflect on a strange question to count today. Your streak stays on this Mac."));
  }
  sheet.showModal();
}

function chooseGame(mode: GameMode): void {
  contentView = "game";
  try { localStorage.setItem("interlude.gameMode", mode); gameMode = mode; }
  catch (error: unknown) { lastStorageError = "Your game preference couldn’t be saved."; native({ action: "error", detail: error instanceof Error ? error.message : lastStorageError }); render(); return; }
  if (mode === "auto") { nextRound(); return; }
  try {
    const saved: RoundState | null = readSavedRound(mode);
    if (saved !== null && !saved.solved) {
      generation += 1; if (mismatchTimer) clearTimeout(mismatchTimer); revealed = []; selected = null; round = saved; save(); render();
    } else nextRound();
  } catch (error: unknown) { lastStorageError = "That saved puzzle couldn’t be opened. Choose Next to start a fresh one."; native({ action: "error", detail: error instanceof Error ? error.message : lastStorageError }); render(); }
}

function showGames(): void {
  const sheet: HTMLDialogElement = openSheet("Play something");
  const choices: HTMLElement = element("div", "game-list", "");
  choices.append(button("Learn a weird thing", "game-option", (): void => { sheet.close(); if (fact) { contentView = "fact"; render(); } else nextFact(); }));
  for (const mode of ["auto", ...gameKinds] as const) {
    const control: HTMLButtonElement = button(mode === "auto" ? "Surprise me" : gameNames[mode], "game-option", (): void => { sheet.close(); chooseGame(mode); });
    control.setAttribute("aria-pressed", String(gameMode === mode));
    choices.append(control);
  }
  sheet.append(choices);
  sheet.showModal();
}

function render(): void {
  if (!round) return;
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
  actions.append(streakButton, settings, back);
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
  const titles: Record<GameKind, string> = { sequence: "Find the next number.", memory: "Find the pairs.", lights: "Turn every light off.", sudoku: "Fill the little grid.", math: "A little mental maths.", pairs: `Make ${round.pairs?.target ?? "the target"}.`, thought: "A strange question." };
  const descriptions: Record<GameKind, string> = { sequence: "Spot the pattern.", memory: "Flip two tiles. Match the shapes.", lights: "A tap flips its tile and the four beside it.", sudoku: "Use 1–4 in each row, column, and box.", math: "Think it through. Choose an answer.", pairs: "Two numbers. One target.", thought: "No single right answer. Go somewhere unexpected." };
  const intro: HTMLElement = element("div", "game-intro", "");
  intro.append(element("span", "eyebrow game-kind", gameNames[round.kind]), element("h1", "title", round.solved ? round.kind === "thought" ? "Keep that thought." : "Nicely done." : titles[round.kind]));
  intro.append(element("p", "description", round.solved ? streakError !== null ? "Complete. Your streak needs a retry." : streak !== null && streakSummary(streak, localDay(new Date())).current > 0 ? `${streakSummary(streak, localDay(new Date())).current} day streak. A little every day.` : "One small moment, well spent." : descriptions[round.kind]));
  if (contentView === "fact") intro.replaceChildren(element("span", "eyebrow", "Learn a weird thing today"));
  main.append(intro);
  const board: HTMLElement = element("section", `board ${round.kind}-board`, "");
  if (contentView === "fact") { board.className = "board fact-board"; main.classList.add("fact-main"); }
  board.setAttribute("aria-label", contentView === "fact" ? "Learn a weird thing today" : round.solved ? "Puzzle completed" : titles[round.kind]);
  const message: HTMLElement = element("p", "feedback", "");
  message.id = "feedback";
  message.setAttribute("role", "status");
  main.append(board, message, readyPrompt());
  root.append(main);
  if (contentView === "fact") {
    renderFact(board);
  } else if (round.kind === "thought") {
    renderThought(board);
  } else if (round.solved) {
    board.classList.add("solved-board");
    const check: HTMLElement = element("div", "success-mark", "✓");
    check.setAttribute("aria-hidden", "true");
    board.append(check, button("Another puzzle", "next", nextRound));
    if (round.kind === "sequence" && round.sequence) feedback(round.sequence.explanation);
    else if (round.kind === "math" && round.math) feedback(round.math.explanation);
    else feedback(context.state === "finished" ? "Switch back whenever you’re ready." : "Codex is still working. You can try another puzzle.");
  } else {
    if (round.kind === "sequence") renderSequence(board);
    if (round.kind === "memory") renderMemory(board);
    if (round.kind === "lights") renderLights(board);
    if (round.kind === "sudoku") renderSudoku(board);
    if (round.kind === "math") renderMath(board);
    if (round.kind === "pairs") renderPairs(board);
  }
  if (lastStorageError) {
    if (contentView === "fact") message.append(element("span", "feedback", lastStorageError));
    else feedback(lastStorageError);
  }
  const footer: HTMLElement = element("footer", "footer", "");
  const reassurance: HTMLElement = element("p", `return-note${lastStorageError || streakError ? " save-error" : ""}`, lastStorageError ?? streakError ?? (contentView === "game" ? "Saved" : ""));
  footer.append(button("Games", "games-button", showGames), reassurance, button(contentView === "fact" ? "Another fact →" : "Next →", "skip", contentView === "fact" ? nextFact : nextRound));
  root.append(footer);
  syncWorkState();
  syncFullscreen();
  syncStreak();
  restoreFocus(focus);
}

nativeWindow.interlude = { update(value: unknown): void {
  const next: GameUpdate = validateUpdate(value);
  const newTurn: boolean = context.session !== next.context.session || context.turn !== next.context.turn;
  context = next.context;
  completionNotice = next.notice;
  pendingCount = next.pendingCount;
  if (!round) {
    openRound();
  } else if (newTurn && context.state === "working" && ((contentView === "fact" && !factRevealed) || (contentView === "game" && round.solved))) {
    nextFact();
  } else if (round) {
    syncWorkState();
  }
}, setFullscreen(active: boolean): void { fullscreenActive = active; syncFullscreen(); },
setDisplayMode(mode: "single" | "companion"): void {
  if (mode !== "single" && mode !== "companion") throw new Error("The display mode is invalid.");
  displayMode = mode;
  syncWorkState();
} };

document.addEventListener("keydown", (event: KeyboardEvent): void => {
  if (event.target instanceof HTMLSelectElement) return;
  const sheet: HTMLDialogElement | null = document.querySelector<HTMLDialogElement>("dialog[open]");
  if (sheet) { if (event.key === "Escape") { event.preventDefault(); sheet.close(); } return; }
  if (event.key === "Escape") { event.preventDefault(); native({ action: "escape" }); return; }
  if (contentView === "game" && round?.kind === "sudoku" && !round.solved && /^[1-4]$/.test(event.key)) { event.preventDefault(); enterSudoku(Number(event.key)); }
  if (contentView === "game" && round?.kind === "sudoku" && !round.solved && ["Backspace", "Delete", "0"].includes(event.key)) { event.preventDefault(); enterSudoku(0); }
});
window.addEventListener("error", (event: ErrorEvent): void => { native({ action: "error", detail: event.message }); root.replaceChildren(element("main", "fatal-error", "This puzzle couldn’t load. Return to Codex and reopen Anti Brain Rot."), button("Back to Codex", "back", (): void => native({ action: "dismiss" }))); });
window.addEventListener("focus", syncStreak);
restoreStreak();
if (restoreTheme() === "ready") {
  restoreColorMode();
  native({ action: "ready" });
}
