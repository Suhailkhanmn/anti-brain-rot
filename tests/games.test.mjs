import assert from "node:assert/strict";
import test from "node:test";
import { countSudokuSolutions, gameForEstimate, makeLights, makeMath, makePairs, makeSequence, makeSudoku, memoryDeck, sudokuCandidates, toggleLights } from "../dist/games.mjs";
import { parseStreak, recordDay, streakSummary } from "../dist/streaks.mjs";
import { thoughtQuestions, makeThought } from "../dist/thoughts.mjs";
import { answerQuiz, drawQuiz, parseQuizDeck, parseQuizRound } from "../dist/quiz.mjs";
import { openingQuizQuestionId, quizQuestions } from "../dist/quiz-questions.mjs";

test("approximate work duration chooses a suitable puzzle", () => {
  for (const duration of [null,5,24,25,59,60,119,120,14400]) {
    const available = duration === null || duration < 25 ? ["sequence","math","thought"] : duration < 60 ? ["memory","math","pairs","thought"] : duration < 120 ? ["lights","pairs","thought"] : ["sudoku","lights","pairs","thought"];
    for (const previous of available) for (let index=0;index<20;index++) { const next=gameForEstimate(duration,previous); assert.ok(available.includes(next)); assert.notEqual(next,previous); }
  }
});

test("mental maths has the correct answer and four distinct choices", () => {
  for(let index=0;index<200;index++) {
    const puzzle=makeMath(index<100?15:120);
    const multiplied=/^(\d+) × (\d+)(?: − (\d+))?$/.exec(puzzle.expression);
    const expected=multiplied?Number(multiplied[1])*Number(multiplied[2])-Number(multiplied[3]??0):puzzle.expression.split(' + ').reduce((sum,value)=>sum+Number(value),0);
    assert.equal(puzzle.answer,expected);assert.equal(new Set(puzzle.choices).size,4);assert.equal(puzzle.choices.filter(value=>value===expected).length,1);
  }
});

test("number pairs have exactly one winning pair", () => {
  for(let index=0;index<200;index++){const puzzle=makePairs();let solutions=0;assert.equal(new Set(puzzle.values).size,6);for(let a=0;a<6;a++)for(let b=a+1;b<6;b++)if(puzzle.values[a]+puzzle.values[b]===puzzle.target)solutions++;assert.equal(solutions,1);}
});

test("daily streaks count activity once and handle date boundaries and missed days", () => {
  let ledger=parseStreak(null);ledger=recordDay(ledger,'2026-11-30');ledger=recordDay(ledger,'2026-12-01');ledger=recordDay(ledger,'2026-12-01');
  assert.equal(ledger.days.length,2);assert.deepEqual(streakSummary(ledger,'2026-12-01'),{current:2,best:2,completedToday:true});assert.equal(streakSummary(ledger,'2026-12-02').current,2);assert.equal(streakSummary(ledger,'2026-12-03').current,0);
  ledger=recordDay(ledger,'2026-12-03');assert.equal(streakSummary(ledger,'2026-12-03').current,1);assert.equal(streakSummary(ledger,'2026-12-03').best,2);
  assert.throws(()=>parseStreak('{"version":1,"days":["2026-02-30"]}'));assert.throws(()=>parseStreak('{"version":1,"days":["2026-12-01","2026-12-01"]}'));assert.deepEqual(parseStreak(JSON.stringify(ledger)),ledger);
});

test("thought questions are original complete prompts and do not immediately repeat", () => {
  assert.equal(new Set(thoughtQuestions.map(question=>question.id)).size,thoughtQuestions.length);assert.ok(thoughtQuestions.length>=20);for(const question of thoughtQuestions){assert.ok(question.question.length>20);assert.ok(question.angle.length>60);assert.notEqual(makeThought(question.id).id,question.id);}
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

test("quiz bank has four distinct answers and a source for every reveal", () => {
  assert.equal(quizQuestions.length, 20);
  assert.equal(new Set(quizQuestions.map(question => question.id)).size, 20);
  for (const question of quizQuestions) {
    assert.equal(question.choices.length, 4);
    assert.equal(new Set(question.choices).size, 4);
    assert.ok(Number.isInteger(question.answer) && question.answer >= 0 && question.answer <= 3);
    assert.equal(new URL(question.source.url).protocol, "https:");
    assert.ok(question.explanation.length > 60);
  }
});

test("quiz deck resumes across reloads without repeating a question within a deck", () => {
  assert.ok(quizQuestions.some(question => question.id === openingQuizQuestionId));
  for (const random of [0, .5, .999999]) {
    const opening = drawQuiz(parseQuizDeck(null), random);
    assert.equal(opening.round.questionId, openingQuizQuestionId);
    assert.equal(opening.deck.pending.length, quizQuestions.length - 1);
  }
  let deck = parseQuizDeck(null);
  let previous = null;
  for (let cycle = 0; cycle < 3; cycle++) {
    const seen = new Set();
    for (let index = 0; index < 20; index++) {
      const draw = drawQuiz(deck, index % 2 === 0 ? 0 : .999999);
      assert.notEqual(draw.round.questionId, previous);
      assert.ok(!seen.has(draw.round.questionId));
      seen.add(draw.round.questionId);
      previous = draw.round.questionId;
      deck = parseQuizDeck(JSON.stringify(draw.deck));
    }
    assert.equal(seen.size, 20);
  }
  assert.throws(() => drawQuiz(deck, 1));
  assert.throws(() => parseQuizDeck('{"version":1,"pending":["missing"],"last":null}'));
  assert.throws(() => parseQuizDeck('{"version":1,"pending":[],"last":false}'));
});

test("quiz answers are immutable, validated and committed once", () => {
  const round = { questionId: quizQuestions[0].id, selected: null };
  const answered = answerQuiz(round, 0);
  assert.equal(round.selected, null);
  assert.equal(answered.selected, 0);
  assert.deepEqual(parseQuizRound(answered), answered);
  assert.throws(() => answerQuiz(answered, 1));
  assert.throws(() => parseQuizRound({ questionId: round.questionId, selected: 4 }));
  assert.throws(() => parseQuizRound({ questionId: "missing", selected: null }));
});
