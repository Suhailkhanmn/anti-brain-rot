import assert from "node:assert/strict";
import test from "node:test";
import { countSudokuSolutions, gameForEstimate, makeLights, makeSequence, makeSudoku, memoryDeck, sudokuCandidates, toggleLights } from "../dist/games.mjs";

test("approximate work duration chooses a suitable puzzle", () => {
  for (const [duration, game] of [[null,"sequence"],[5,"sequence"],[24,"sequence"],[25,"memory"],[59,"memory"],[60,"lights"],[119,"lights"],[120,"sudoku"],[14400,"sudoku"]]) assert.equal(gameForEstimate(duration), game);
});

test("generated short patterns have one correct choice and distinct alternatives", () => {
  for (let index = 0; index < 200; index += 1) {
    const puzzle = makeSequence();
    assert.equal(new Set(puzzle.choices).size, 4);
    assert.equal(puzzle.choices.filter(value => value === puzzle.answer).length, 1);
    const values = [...puzzle.values, puzzle.answer];
    assert.ok(values.every((value,index) => index === 0 || value > values[index-1]));
  }
});

test("memory grids contain exactly six matching pairs", () => {
  for (let index = 0; index < 30; index += 1) {
    const deck = memoryDeck();
    assert.equal(deck.length, 12);
    for (let value = 0; value < 6; value += 1) assert.equal(deck.filter(entry => entry === value).length, 2);
  }
});

test("lights-out rounds start unsolved and have a real solution", () => {
  for (let index = 0; index < 50; index += 1) {
    const board = makeLights();
    assert.ok(board.some(Boolean));
    let solved = false;
    for (let mask = 0; mask < 512; mask += 1) {
      let attempt = [...board];
      for (let cell = 0; cell < 9; cell += 1) if (mask & (1 << cell)) attempt = toggleLights(attempt, cell);
      if (attempt.every(value => !value)) { solved = true; break; }
    }
    assert.ok(solved);
  }
});

test("mini sudoku always has one solution, consistent clues, and valid rows, columns and boxes", () => {
  for (let index = 0; index < 100; index += 1) {
    const puzzle = makeSudoku();
    assert.equal(countSudokuSolutions(puzzle.clues, 2), 1);
    assert.ok(puzzle.clues.some(value => value === 0));
    puzzle.clues.forEach((value,position) => { if (value) assert.equal(value, puzzle.solution[position]); });
    puzzle.solution.forEach((value,position) => assert.ok(sudokuCandidates(puzzle.solution, position).includes(value)));
  }
});
