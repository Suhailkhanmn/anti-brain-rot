export type GameKind = "quiz" | "sequence" | "memory" | "lights" | "sudoku" | "math" | "pairs" | "thought";
export type SequencePuzzle = { values: number[]; answer: number; explanation: string; choices: number[] };
export type SudokuPuzzle = { solution: number[]; clues: number[] };
export type MathPuzzle = { expression: string; answer: number; choices: number[]; explanation: string };
export type PairPuzzle = { values: number[]; target: number };
export const gameKinds: readonly GameKind[] = ["quiz", "sequence", "math", "pairs", "memory", "lights", "sudoku", "thought"];

export function gameForEstimate(seconds: number | null, previous: GameKind | null): GameKind {
  const options: GameKind[] = seconds === null || seconds < 25 ? ["sequence", "math", "thought"] : seconds < 60 ? ["memory", "math", "pairs", "thought"] : seconds < 120 ? ["lights", "pairs", "thought"] : ["sudoku", "lights", "pairs", "thought"];
  return shuffled(options.filter((kind: GameKind): boolean => kind !== previous))[0]!;
}

export function makeMath(seconds: number | null): MathPuzzle {
  const large: boolean = seconds !== null && seconds >= 60;
  const first: number = 3 + Math.floor(Math.random() * (large ? 17 : 9));
  const second: number = 2 + Math.floor(Math.random() * 8);
  const extra: number = 1 + Math.floor(Math.random() * 9);
  const operation: number = Math.floor(Math.random() * 3);
  const expression: string = operation === 0 ? `${first} + ${second} + ${extra}` : operation === 1 ? `${first} × ${second}` : `${first} × ${second} − ${extra}`;
  const answer: number = operation === 0 ? first + second + extra : operation === 1 ? first * second : first * second - extra;
  const explanation: string = operation === 0 ? `${first} + ${second} = ${first + second}; add ${extra} to get ${answer}.` : operation === 1 ? `${first} groups of ${second} make ${answer}.` : `${first} × ${second} = ${first * second}; subtract ${extra} to get ${answer}.`;
  const choices: number[] = shuffled([answer, ...shuffled([-4, -2, -1, 1, 2, 4]).slice(0, 3).map((offset: number): number => answer + offset)]);
  return { expression, answer, choices, explanation };
}

export function makePairs(): PairPuzzle {
  const values: number[] = shuffled(Array.from({ length: 28 }, (_, index: number): number => index + 2)).slice(0, 6);
  const sums: number[] = values.flatMap((first: number, index: number): number[] => values.slice(index + 1).map((second: number): number => first + second));
  const unique: number[] = sums.filter((sum: number): boolean => sums.filter((other: number): boolean => other === sum).length === 1);
  return { values, target: shuffled(unique)[0]! };
}

export function shuffled<T>(values: readonly T[]): T[] {
  const result: T[] = [...values];
  for (let index: number = result.length - 1; index > 0; index -= 1) {
    const other: number = Math.floor(Math.random() * (index + 1));
    [result[index], result[other]] = [result[other]!, result[index]!];
  }
  return result;
}

export function makeSequence(): SequencePuzzle {
  const start: number = 1 + Math.floor(Math.random() * 8);
  const step: number = 2 + Math.floor(Math.random() * 5);
  const kind: number = Math.floor(Math.random() * 3);
  const values: number[] = Array.from({ length: 5 }, (_, index: number): number => {
    if (kind === 0) return start + index * step;
    if (kind === 1) return start * 2 ** index;
    return start + index * (index + 1);
  });
  const answer: number = values[4]!;
  const choices: number[] = shuffled([answer, answer + step, answer - 1, answer + 1]);
  const explanation: string = kind === 0 ? `Add ${step} each time.` : kind === 1 ? "Double each number." : "The gaps grow by two: 2, 4, 6, 8.";
  return { values: values.slice(0, 4), answer, choices, explanation };
}

export function memoryDeck(): number[] {
  return shuffled([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
}

export function toggleLights(board: readonly boolean[], index: number): boolean[] {
  const row: number = Math.floor(index / 3);
  const col: number = index % 3;
  return board.map((value: boolean, position: number): boolean => {
    const distance: number = Math.abs(Math.floor(position / 3) - row) + Math.abs(position % 3 - col);
    return distance <= 1 ? !value : value;
  });
}

export function makeLights(): boolean[] {
  let board: boolean[] = Array.from({ length: 9 }, (): boolean => false);
  for (const index of shuffled([0, 1, 2, 3, 4, 5, 6, 7, 8]).slice(0, 4)) board = toggleLights(board, index);
  return board;
}

export function sudokuCandidates(board: readonly number[], index: number): number[] {
  const row: number = Math.floor(index / 4);
  const col: number = index % 4;
  return [1, 2, 3, 4].filter((value: number): boolean => !board.some((entry: number, position: number): boolean => {
    if (position === index || entry !== value) return false;
    return Math.floor(position / 4) === row || position % 4 === col || (Math.floor(position / 8) === Math.floor(row / 2) && Math.floor((position % 4) / 2) === Math.floor(col / 2));
  }));
}

export function countSudokuSolutions(board: readonly number[], limit: number): number {
  const index: number = board.indexOf(0);
  if (index < 0) return board.every((value: number, position: number): boolean => sudokuCandidates(board, position).includes(value)) ? 1 : 0;
  let count: number = 0;
  for (const value of sudokuCandidates(board, index)) {
    const next: number[] = [...board];
    next[index] = value;
    count += countSudokuSolutions(next, limit - count);
    if (count >= limit) return count;
  }
  return count;
}

export function makeSudoku(): SudokuPuzzle {
  const digits: number[] = shuffled([1, 2, 3, 4]);
  const rows: number[] = shuffled([[0, 1], [2, 3]]).flatMap((pair: number[]): number[] => shuffled(pair));
  const cols: number[] = shuffled([[0, 1], [2, 3]]).flatMap((pair: number[]): number[] => shuffled(pair));
  const base: number[] = [0, 1, 2, 3, 2, 3, 0, 1, 1, 2, 3, 0, 3, 0, 1, 2];
  const solution: number[] = rows.flatMap((row: number): number[] => cols.map((col: number): number => digits[base[row * 4 + col]!]!));
  let clues: number[] = [...solution];
  for (const index of shuffled(Array.from({ length: 16 }, (_, position: number): number => position))) {
    if (clues.filter(Boolean).length <= 6) break;
    const next: number[] = [...clues];
    next[index] = 0;
    if (countSudokuSolutions(next, 2) === 1) clues = next;
  }
  return { solution, clues };
}
