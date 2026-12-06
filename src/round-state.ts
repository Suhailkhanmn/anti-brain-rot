import { countSudokuSolutions, gameKinds, sudokuCandidates, type GameKind, type MathPuzzle, type PairPuzzle, type SequencePuzzle, type SudokuPuzzle } from "./games";
import { parseQuizRound, type QuizRound } from "./quiz";
import { type ThoughtQuestion } from "./thoughts";

export type RoundState = { kind: GameKind; sequence: SequencePuzzle | null; memory: number[]; matched: number[]; lights: boolean[]; sudoku: SudokuPuzzle | null; entries: number[]; solved: boolean; math: MathPuzzle | null; pairs: PairPuzzle | null; thought: ThoughtQuestion | null; thoughtRevealed: boolean; quiz: QuizRound | null };
export type GameMode = "auto" | GameKind;

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("The saved puzzle has an invalid format.");
  return value as Record<string, unknown>;
}

function integers(value: unknown, minimum: number, maximum: number): number[] {
  if (!Array.isArray(value) || !value.every((item: unknown): item is number => typeof item === "number" && Number.isSafeInteger(item) && item >= minimum && item <= maximum)) throw new Error("The saved puzzle contains invalid numbers.");
  return [...value];
}

function text(value: unknown): string {
  if (typeof value !== "string" || value.trim().length === 0) throw new Error("The saved puzzle text is missing.");
  return value;
}

function fourChoices(value: unknown, answer: number): number[] {
  const choices: number[] = integers(value, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
  if (choices.length !== 4 || new Set(choices).size !== 4 || !choices.includes(answer)) throw new Error("The saved puzzle choices are invalid.");
  return choices;
}

export function parseGameKind(value: string): GameKind {
  if (!gameKinds.includes(value as GameKind)) throw new Error("The saved activity is unavailable.");
  return value as GameKind;
}

export function parseGameMode(value: string | null): GameMode {
  return value === null ? "quiz" : value === "auto" ? "auto" : parseGameKind(value);
}

function parseSequence(value: unknown): SequencePuzzle {
  const input: Record<string, unknown> = record(value);
  const values: number[] = integers(input.values, 1, Number.MAX_SAFE_INTEGER);
  const answer: unknown = input.answer;
  if (values.length !== 4 || typeof answer !== "number" || !Number.isSafeInteger(answer)) throw new Error("The saved number pattern is invalid.");
  const full: number[] = [...values, answer];
  const gaps: number[] = full.slice(1).map((item: number, index: number): number => item - full[index]!);
  const arithmetic: boolean = gaps[0]! > 0 && gaps.every((gap: number): boolean => gap === gaps[0]);
  const doubling: boolean = full.slice(1).every((item: number, index: number): boolean => item === full[index]! * 2);
  const increasingGaps: boolean = gaps.every((gap: number, index: number): boolean => gap === 2 * (index + 1));
  if (!arithmetic && !doubling && !increasingGaps) throw new Error("The saved pattern has no supported answer.");
  return { values, answer, choices: fourChoices(input.choices, answer), explanation: text(input.explanation) };
}

function parseMath(value: unknown): MathPuzzle {
  const input: Record<string, unknown> = record(value);
  const expression: string = text(input.expression);
  const multiplied: RegExpExecArray | null = /^(\d+) × (\d+)(?: − (\d+))?$/.exec(expression);
  const added: RegExpExecArray | null = /^(\d+) \+ (\d+) \+ (\d+)$/.exec(expression);
  if (multiplied === null && added === null) throw new Error("The saved maths expression is invalid.");
  const expected: number = multiplied !== null ? Number(multiplied[1]) * Number(multiplied[2]) - Number(multiplied[3] ?? 0) : Number(added![1]) + Number(added![2]) + Number(added![3]);
  if (!Number.isSafeInteger(expected) || input.answer !== expected) throw new Error("The saved maths answer is inconsistent.");
  return { expression, answer: expected, explanation: text(input.explanation), choices: fourChoices(input.choices, expected) };
}

function parseSudoku(value: unknown, entries: number[], solved: boolean): SudokuPuzzle {
  const input: Record<string, unknown> = record(value);
  const clues: number[] = integers(input.clues, 0, 4);
  const solution: number[] = integers(input.solution, 1, 4);
  if (clues.length !== 16 || solution.length !== 16 || entries.length !== 16 || entries.some((entry: number): boolean => entry < 0 || entry > 4)) throw new Error("The saved Sudoku grid is invalid.");
  if (!solution.every((value: number, index: number): boolean => sudokuCandidates(solution, index).includes(value)) || clues.some((value: number, index: number): boolean => value !== 0 && (value !== solution[index] || entries[index] !== value)) || countSudokuSolutions(clues, 2) !== 1) throw new Error("The saved Sudoku clues and solution disagree.");
  if (!entries.every((entry: number, index: number): boolean => entry === 0 || sudokuCandidates(entries, index).includes(entry))) throw new Error("The saved Sudoku entries conflict.");
  if (solved !== entries.every((entry: number, index: number): boolean => entry === solution[index])) throw new Error("The saved Sudoku completion is inconsistent.");
  return { clues, solution };
}

/** Validate at the storage boundary, returning owned arrays instead of trusting JSON shapes. */
export function parseRound(raw: string | null, kind: GameKind): RoundState | null {
  if (raw === null) return null;
  const input: Record<string, unknown> = record(JSON.parse(raw) as unknown);
  if (input.kind !== kind || typeof input.solved !== "boolean") throw new Error("The saved puzzle identity is invalid.");
  const solved: boolean = input.solved;
  const entries: number[] = integers(input.entries, 0, 16);
  const memory: number[] = integers(input.memory, 0, 5);
  const matched: number[] = integers(input.matched, 0, 11);
  if (!Array.isArray(input.lights) || !input.lights.every((value: unknown): value is boolean => typeof value === "boolean")) throw new Error("The saved lights grid is invalid.");
  const lights: boolean[] = [...input.lights];
  const result: RoundState = { kind, solved, entries, memory, matched, lights, sequence: null, sudoku: null, math: null, pairs: null, thought: null, thoughtRevealed: false, quiz: null };
  if (kind !== "memory" && (memory.length !== 0 || matched.length !== 0)) throw new Error("The saved puzzle has unrelated memory state.");
  if (kind !== "lights" && lights.length !== 0) throw new Error("The saved puzzle has unrelated lights state.");
  if (kind !== "sudoku" && kind !== "pairs" && entries.length !== 0) throw new Error("The saved puzzle has unrelated entries.");
  if (kind === "sequence") result.sequence = parseSequence(input.sequence);
  if (kind === "math") result.math = parseMath(input.math);
  if (kind === "memory") {
    if (memory.length !== 12 || new Set(matched).size !== matched.length || Array.from({ length: 6 }, (_, index: number): number => index).some((value: number): boolean => memory.filter((card: number): boolean => card === value).length !== 2 || ![0, 2].includes(matched.filter((index: number): boolean => memory[index] === value).length)) || solved !== (matched.length === 12)) throw new Error("The saved memory pairs are inconsistent.");
  }
  if (kind === "lights" && (lights.length !== 9 || solved !== lights.every((value: boolean): boolean => !value))) throw new Error("The saved lights completion is inconsistent.");
  if (kind === "sudoku") result.sudoku = parseSudoku(input.sudoku, entries, solved);
  if (kind === "pairs") {
    const pairs: Record<string, unknown> = record(input.pairs);
    const values: number[] = integers(pairs.values, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
    if (values.length !== 6 || new Set(values).size !== 6 || typeof pairs.target !== "number" || !Number.isSafeInteger(pairs.target) || entries.length > 2 || new Set(entries).size !== entries.length || entries.some((index: number): boolean => index > 5)) throw new Error("The saved number pairs are invalid.");
    const target: number = pairs.target;
    const solutions: number = values.reduce((count: number, value: number, index: number): number => count + values.slice(index + 1).filter((other: number): boolean => value + other === target).length, 0);
    if (solutions !== 1 || solved !== (entries.length === 2 && entries.reduce((sum: number, index: number): number => sum + values[index]!, 0) === target)) throw new Error("The saved number pairs completion is inconsistent.");
    result.pairs = { values, target };
  }
  if (kind === "thought") {
    const thought: Record<string, unknown> = record(input.thought);
    if (typeof input.thoughtRevealed !== "boolean" || (solved && !input.thoughtRevealed)) throw new Error("The saved reflection completion is inconsistent.");
    result.thought = { id: text(thought.id), question: text(thought.question), angle: text(thought.angle) };
    result.thoughtRevealed = input.thoughtRevealed;
  }
  if (kind === "quiz") {
    result.quiz = parseQuizRound(input.quiz);
    if (solved !== (result.quiz.selected !== null)) throw new Error("The saved quiz answer and completion disagree.");
  }
  return result;
}
