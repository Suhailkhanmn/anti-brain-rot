import { gameForEstimate, makeLights, makeSequence, makeSudoku, memoryDeck, sudokuCandidates, toggleLights, type GameKind, type SequencePuzzle, type SudokuPuzzle } from "./games";

type NativeMessage = { action: "dismiss" | "ready" | "error"; detail?: string };
type WorkContext = { session: string; turn: string; seconds: number | null; state: "working" | "waiting" | "finished" };
type NativeWindow = Window & { webkit?: { messageHandlers: { interlude: { postMessage: (message: NativeMessage) => void } } }; interlude?: { update: (context: WorkContext) => void } };
type RoundState = { kind: GameKind; sequence: SequencePuzzle | null; memory: number[]; matched: number[]; lights: boolean[]; sudoku: SudokuPuzzle | null; entries: number[]; solved: boolean };
const nativeWindow: NativeWindow = window as NativeWindow;
const root: HTMLElement = document.querySelector<HTMLElement>("#app")!;
let context: WorkContext = { session: "", turn: "", seconds: null, state: "working" };
let round: RoundState | null = null;
let revealed: number[] = [];
let selected: number | null = null;
let moves: number = 0;
let mismatchTimer: ReturnType<typeof setTimeout> | null = null;
let generation: number = 0;
let lastStorageError: string | null = null;
let interacted: boolean = false;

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

function save(): void {
  if (!round) return;
  try { localStorage.setItem(`interlude.round.${round.kind}`, JSON.stringify(round)); lastStorageError = null; }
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
  return saved as RoundState;
}

function nextRound(): void {
  generation += 1;
  if (mismatchTimer) clearTimeout(mismatchTimer);
  interacted = false;
  revealed = [];
  selected = null;
  moves = 0;
  const kind: GameKind = gameForEstimate(context.seconds);
  const sudoku: SudokuPuzzle | null = kind === "sudoku" ? makeSudoku() : null;
  round = { kind, sequence: kind === "sequence" ? makeSequence() : null, memory: kind === "memory" ? memoryDeck() : [], matched: [], lights: kind === "lights" ? makeLights() : [], sudoku, entries: sudoku ? [...sudoku.clues] : [], solved: false };
  save();
  render();
}

function openRound(): void {
  generation += 1;
  if (mismatchTimer) clearTimeout(mismatchTimer);
  revealed = [];
  selected = null;
  moves = 0;
  interacted = false;
  try { round = readSavedRound(gameForEstimate(context.seconds)); }
  catch (error: unknown) {
    round = null;
    native({ action: "error", detail: error instanceof Error ? error.message : "Saved puzzle failed" });
    root.replaceChildren(element("main", "fatal-error", "Your saved puzzle couldn’t be opened. You can start a fresh one."), button("Start a fresh puzzle", "next", nextRound), button("Back to Codex", "back", (): void => native({ action: "dismiss" })));
    return;
  }
  if (!round || round.solved) nextRound();
  else render();
}

function complete(): void {
  if (!round) return;
  round.solved = true;
  save();
  render();
  document.querySelector<HTMLButtonElement>(".next")?.focus();
}

function feedback(message: string): void {
  const target: HTMLElement | null = document.querySelector("#feedback");
  if (target) target.textContent = message;
}

function estimateText(): string {
  if (context.seconds === null) return "A quick warm-up";
  if (context.seconds < 60) return `About ${Math.max(10, Math.round(context.seconds / 10) * 10)} sec · estimated`;
  return `About ${Math.max(1, Math.round(context.seconds / 60))} min · estimated`;
}

function validateContext(value: unknown): WorkContext {
  if (!value || typeof value !== "object") throw new Error("The Codex work signal is missing.");
  const input: Partial<WorkContext> = value;
  if (typeof input.session !== "string" || typeof input.turn !== "string" || !["working", "waiting", "finished"].includes(String(input.state)) || !(input.seconds === null || (typeof input.seconds === "number" && Number.isInteger(input.seconds) && input.seconds >= 5 && input.seconds <= 14400))) throw new Error("The Codex work signal has an invalid duration or state.");
  return input as WorkContext;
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
      interacted = true;
      if (value === puzzle.answer) complete();
      else { choice.classList.add("incorrect"); choice.disabled = true; feedback("Not quite. Look at the gaps between numbers."); }
    });
    choices.append(choice);
  }
  board.append(choices);
}

const memoryShapes: string[] = ["◯", "△", "◇", "+", "≋", "✳"];
const memoryNames: string[] = ["circle", "triangle", "diamond", "cross", "waves", "star"];

function flipCard(index: number): void {
  if (!round || revealed.length === 2 || round.matched.includes(index) || revealed.includes(index)) return;
  interacted = true;
  revealed.push(index);
  if (revealed.length === 2) {
    moves += 1;
    if (round.memory[revealed[0]!] === round.memory[revealed[1]!]) {
      round.matched.push(...revealed);
      revealed = [];
      save();
      if (round.matched.length === round.memory.length) { complete(); return; }
    } else {
      const captured: number = generation;
      mismatchTimer = setTimeout((): void => { if (captured !== generation) return; revealed = []; render(); document.querySelector<HTMLButtonElement>(`[data-card="${index}"]`)?.focus(); }, 850);
    }
  }
  render();
  document.querySelector<HTMLButtonElement>(`[data-card="${index}"]`)?.focus();
}

function renderMemory(board: HTMLElement): void {
  if (!round) return;
  const grid: HTMLElement = element("div", "memory-grid", "");
  for (const [index, value] of round.memory.entries()) {
    const matched: boolean = round.matched.includes(index);
    const visible: boolean = matched || revealed.includes(index);
    const card: HTMLButtonElement = button(visible ? memoryShapes[value]! : "", `memory-card${visible ? " revealed" : ""}${matched ? " matched" : ""}`, (): void => flipCard(index));
    card.dataset.card = String(index);
    card.setAttribute("aria-label", visible ? `Card ${index + 1}, ${memoryNames[value]}, ${matched ? "matched" : "revealed"}` : `Reveal card ${index + 1}`);
    card.setAttribute("aria-pressed", String(visible));
    if (matched) card.disabled = true;
    grid.append(card);
  }
  board.append(grid);
  feedback(`${round.matched.length / 2} of 6 pairs${moves ? ` · ${moves} ${moves === 1 ? "turn" : "turns"}` : ""}`);
}

function renderLights(board: HTMLElement): void {
  if (!round) return;
  const grid: HTMLElement = element("div", "lights-grid", "");
  for (const [index, on] of round.lights.entries()) {
    const light: HTMLButtonElement = button("", `light${on ? " on" : ""}`, (): void => {
      if (!round) return;
      interacted = true;
      round.lights = toggleLights(round.lights, index);
      moves += 1;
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
  feedback(moves ? `${moves} ${moves === 1 ? "move" : "moves"}` : "Tap a light to begin.");
}

function enterSudoku(value: number): void {
  if (!round?.sudoku || selected === null || round.sudoku.clues[selected]) return;
  interacted = true;
  if (value && !sudokuCandidates(round.entries, selected).includes(value)) {
    feedback("That number already appears in this row, column, or box.");
    return;
  }
  round.entries[selected] = value;
  save();
  if (round.entries.every((entry: number, index: number): boolean => entry === round!.sudoku!.solution[index])) complete();
  else render();
}

function renderSudoku(board: HTMLElement): void {
  if (!round?.sudoku) return;
  const grid: HTMLElement = element("div", "sudoku-grid", "");
  for (const [index, value] of round.entries.entries()) {
    const fixed: boolean = Boolean(round.sudoku.clues[index]);
    const cell: HTMLButtonElement = button(value ? String(value) : "", `sudoku-cell${fixed ? " fixed" : ""}${selected === index ? " selected" : ""}`, (): void => { interacted = true; selected = index; render(); document.querySelector<HTMLButtonElement>(`[data-cell="${index}"]`)?.focus(); });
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
    key.disabled = selected === null;
    keypad.append(key);
  }
  board.append(keypad);
  feedback(selected === null ? "Choose an empty square. Use keys 1–4 to fill it." : "Each row, column, and box needs 1–4.");
}

function render(): void {
  if (!round) return;
  root.replaceChildren();
  const header: HTMLElement = element("header", "header", "");
  const brand: HTMLElement = element("div", "brand", "");
  const mark: HTMLElement = element("span", "mark", "⠿");
  mark.setAttribute("aria-hidden", "true");
  brand.append(mark, element("span", "", "Anti Brain Rot"));
  header.append(brand, button("Back to Codex ↗", "back", (): void => native({ action: "dismiss" })));
  root.append(header);
  const main: HTMLElement = element("main", "main", "");
  const status: HTMLElement = element("p", "work-status", "");
  const dot: HTMLElement = element("span", "status-dot", "");
  dot.setAttribute("aria-hidden", "true");
  status.append(dot, document.createTextNode("Codex is working"));
  main.append(status, element("p", "estimate", estimateText()));
  const titles: Record<GameKind, string> = { sequence: "What comes next?", memory: "Find the pairs.", lights: "A little lights out.", sudoku: "Small grid. Deep focus." };
  const descriptions: Record<GameKind, string> = { sequence: "A small pattern to get your mind moving.", memory: "Turn two tiles. Keep the matches.", lights: "Turn every light off. A tap flips its neighbours, too.", sudoku: "Fill each row, column, and box with 1–4. No repeats." };
  main.append(element("h1", "title", round.solved ? "Nicely done." : titles[round.kind]));
  main.append(element("p", "description", round.solved ? "A little clearer. Ready for another?" : descriptions[round.kind]));
  const board: HTMLElement = element("section", `board ${round.kind}-board`, "");
  board.setAttribute("aria-label", round.solved ? "Puzzle completed" : titles[round.kind]);
  const message: HTMLElement = element("p", "feedback", "");
  message.id = "feedback";
  message.setAttribute("role", "status");
  main.append(board, message);
  root.append(main);
  if (round.solved) {
    const check: HTMLElement = element("div", "success-mark", "✓");
    check.setAttribute("aria-hidden", "true");
    board.append(check, button("One more", "next", nextRound));
    if (round.kind === "sequence" && round.sequence) feedback(round.sequence.explanation);
    else feedback("Codex will bring you back when it’s ready.");
  } else {
    if (round.kind === "sequence") renderSequence(board);
    if (round.kind === "memory") renderMemory(board);
    if (round.kind === "lights") renderLights(board);
    if (round.kind === "sudoku") renderSudoku(board);
  }
  if (lastStorageError) feedback(lastStorageError);
  const footer: HTMLElement = element("footer", "footer", "");
  footer.append(element("span", "return-note", "Your puzzle is saved when Codex brings you back."));
  if (!round.solved) footer.append(button("Another puzzle", "skip", nextRound));
  root.append(footer);
}

nativeWindow.interlude = { update(value: unknown): void {
  const next: WorkContext = validateContext(value);
  const newWork: boolean = context.turn !== next.turn || context.session !== next.session;
  context = next;
  if (newWork) {
    openRound();
  } else if (round) {
    const estimate: HTMLElement | null = document.querySelector(".estimate");
    if (estimate) estimate.textContent = estimateText();
    // Keep an in-progress puzzle intact when Codex revises its estimate.
    if (!round.solved && !interacted && next.seconds !== null && gameForEstimate(next.seconds) !== round.kind) openRound();
  }
} };

document.addEventListener("keydown", (event: KeyboardEvent): void => {
  if (event.key === "Escape") { native({ action: "dismiss" }); return; }
  if (round?.kind === "sudoku" && !round.solved && /^[1-4]$/.test(event.key)) { event.preventDefault(); enterSudoku(Number(event.key)); }
  if (round?.kind === "sudoku" && !round.solved && ["Backspace", "Delete", "0"].includes(event.key)) { event.preventDefault(); enterSudoku(0); }
});
window.addEventListener("error", (event: ErrorEvent): void => { native({ action: "error", detail: event.message }); root.replaceChildren(element("main", "fatal-error", "This puzzle couldn’t load. Return to Codex and reopen Anti Brain Rot."), button("Back to Codex", "back", (): void => native({ action: "dismiss" }))); });
native({ action: "ready" });
