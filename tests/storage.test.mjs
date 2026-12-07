import assert from "node:assert/strict";
import test from "node:test";
import { makeSequence, makeMath, makePairs, makeSudoku, makeLights, memoryDeck, gameKinds } from "../dist/games.mjs";
import { drawQuiz, parseQuizDeck } from "../dist/quiz.mjs";
import { makeThought } from "../dist/thoughts.mjs";
import { parseRound } from "../dist/round-state.mjs";
import { parseWorkUpdate, workLabel } from "../dist/work-state.mjs";

function fixture(kind) {
  const sudoku = kind === "sudoku" ? makeSudoku() : null;
  return { kind, solved:false, sequence:kind === "sequence" ? makeSequence() : null, math:kind === "math" ? makeMath(120) : null, pairs:kind === "pairs" ? makePairs() : null, sudoku, entries:sudoku ? [...sudoku.clues] : [], lights:kind === "lights" ? makeLights() : [], memory:kind === "memory" ? memoryDeck() : [], matched:[], thought:kind === "thought" ? makeThought(null) : null, thoughtRevealed:false, quiz:kind === "quiz" ? drawQuiz(parseQuizDeck(null), 0).round : null };
}

test("all current round formats restore independent arrays and preserve unfinished Sudoku entries", () => {
  for (const kind of gameKinds) {
    const round = fixture(kind);
    if (round.sudoku) { const cell=round.entries.indexOf(0); round.entries[cell]=round.sudoku.solution[cell]; }
    const raw = JSON.stringify(round);
    const parsed = parseRound(raw, kind);
    assert.deepEqual(parsed, round);
    parsed.entries.push(0);
    assert.equal(JSON.stringify(round), raw);
  }
});

test("saved Memory and Sudoku reject impossible states and inconsistent completion", () => {
  const memory=fixture("memory");
  for (const invalid of [ {...memory,memory:[0,0,1,1,2,2,3,3,4,4,5,6]}, {...memory,matched:[0,0]}, {...memory,matched:[0]}, {...memory,solved:true} ]) assert.throws(()=>parseRound(JSON.stringify(invalid),"memory"));
  const sudoku=fixture("sudoku");
  const cell=sudoku.entries.findIndex((value,index)=>value===0 && sudoku.sudoku.solution[index]!==0);
  for (const invalid of [ {...sudoku,sudoku:{clues:Array(16).fill(1),solution:Array(16).fill(0)},entries:Array(16).fill(1)}, {...sudoku,sudoku:{...sudoku.sudoku,clues:Array(16).fill(0)}}, {...sudoku,entries:sudoku.entries.map((value,index)=>index===cell?5:value)}, {...sudoku,solved:true} ]) assert.throws(()=>parseRound(JSON.stringify(invalid),"sudoku"));
});

test("every game rejects malformed domain state", () => {
  const invalid = [
    ["sequence", round=>({...round,sequence:{...round.sequence,answer:999999}})],
    ["math", round=>({...round,math:{...round.math,answer:round.math.answer+1}})],
    ["pairs", round=>({...round,pairs:{...round.pairs,values:[1,1,1,1,1,1]}})],
    ["pairs", round=>({...round,entries:[1,1]})],
    ["lights", round=>({...round,lights:Array(9).fill(false)})],
    ["thought", round=>({...round,solved:true,thoughtRevealed:false})],
    ["quiz", round=>({...round,solved:true})]
  ];
  for (const [kind, corrupt] of invalid) assert.throws(()=>parseRound(JSON.stringify(corrupt(fixture(kind))),kind));
  assert.equal(parseRound(null,"quiz"),null);
  assert.throws(()=>parseRound("{","quiz"));
  assert.throws(()=>parseRound(JSON.stringify(fixture("math")),"quiz"));
});

test("aggregate bridge accepts honest idle, mixed attention and terminal Ready", () => {
  const task={session:"test-session",turn:"test-turn",seconds:120,state:"working"};
  const base={status:"idle",context:null,estimatedSeconds:null,activeCount:0,waitingCount:0,inputCount:0,inputNotice:null,notice:null,pendingCount:0};
  assert.deepEqual(parseWorkUpdate(base),base);
  const mixed={...base,status:"attention",context:task,estimatedSeconds:120,activeCount:2,waitingCount:1};
  assert.deepEqual(parseWorkUpdate(mixed),mixed);
  const question = {...base,status:"attention",context:task,activeCount:1,estimatedSeconds:120,inputCount:1,inputNotice:{session:task.session,turn:task.turn,kind:"async-question"}};
  assert.deepEqual(parseWorkUpdate(question),question);
  assert.throws(()=>parseWorkUpdate({...question,inputCount:0}));
  assert.throws(()=>parseWorkUpdate({...question,inputNotice:{...question.inputNotice,kind:"unknown"}}));
  assert.equal(workLabel(mixed.status),"Codex is waiting");
  const ready={...base,status:"ready",notice:{session:task.session,turn:task.turn},pendingCount:1};
  assert.deepEqual(parseWorkUpdate(ready),ready);
  for (const invalid of [{...base,status:"ready"},{...base,context:{...task,state:"finished"}},{...mixed,status:"working"},{...mixed,waitingCount:3},{...mixed,notice:ready.notice,pendingCount:1},{...mixed,context:null},{...base,estimatedSeconds:50},{...base,pendingCount:-1},{...ready,notice:null}]) assert.throws(()=>parseWorkUpdate(invalid));
});
