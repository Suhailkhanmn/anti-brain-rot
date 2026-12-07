import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";
import { makeSudoku } from "../dist/games.mjs";
import { drawQuiz, parseQuizDeck } from "../dist/quiz.mjs";
import { openingQuizQuestionId } from "../dist/quiz-questions.mjs";

const source = await readFile(new URL("../dist/app.mjs", import.meta.url), "utf8");
const idle = {status:"idle",context:null,estimatedSeconds:null,activeCount:0,waitingCount:0,inputCount:0,inputNotice:null,notice:null,pendingCount:0};
const working = {...idle,status:"working",context:{session:"fixture",turn:"one",seconds:120,state:"working"},estimatedSeconds:120,activeCount:1};

/** An inert DOM and native bridge exercise application event handlers without a browser or user stores. */
function harness(entries, failures) {
  const stored=new Map(entries);
  const messages=[];
  let document;
  function descendants(node) { return node.children.flatMap(child=>[child,...descendants(child)]); }
  function matches(node, selector) {
    if(selector.includes(":not(:disabled)")) {if(node.disabled)return false;selector=selector.replace(":not(:disabled)","");}
    const tag=/^[a-z]+/.exec(selector)?.[0];
    if(tag && node.tagName!==tag)return false;
    const id=/#([\w-]+)/.exec(selector)?.[1];
    if(id && node.id!==id)return false;
    for(const found of selector.matchAll(/\.([\w-]+)/g))if(!node.classList.contains(found[1]))return false;
    for(const found of selector.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {const value=node.getAttribute(found[1]);if(found[2]===undefined?value===null:value!==found[2])return false;}
    return true;
  }
  class Element {
    constructor(tag) {this.tagName=tag;this.children=[];this.parent=null;this.dataset={};this.attributes=new Map();this.className="";this.textContent="";this.listeners=new Map();this.disabled=false;this.hidden=false;this.open=false;}
    get classList() {return {contains:name=>this.className.split(" ").includes(name),add:(...names)=>{this.className=[...new Set([...this.className.split(" ").filter(Boolean),...names])].join(" ");},remove:(...names)=>{this.className=this.className.split(" ").filter(name=>!names.includes(name)).join(" ");},toggle:(name,on)=>{const enabled=on??!this.classList.contains(name);if(enabled)this.classList.add(name);else this.classList.remove(name);return enabled;}};}
    get isConnected() {return this===document.documentElement || Boolean(this.parent?.isConnected);}
    append(...children) {for(const child of children){if(child.parent)child.remove();child.parent=this;this.children.push(child);}}
    replaceChildren(...children) {for(const child of [...this.children])child.remove();this.append(...children);}
    remove() {if(this.contains(document.activeElement))document.activeElement=document.body;if(this.parent)this.parent.children=this.parent.children.filter(child=>child!==this);this.parent=null;}
    contains(node) {return node===this || this.children.some(child=>child.contains(node));}
    setAttribute(name,value) {if(name.startsWith("data-"))this.dataset[name.slice(5).replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase())]=String(value);else this.attributes.set(name,String(value));}
    getAttribute(name) {if(name==="disabled")return this.disabled?"":null;if(name==="open")return this.open?"":null;if(name.startsWith("data-"))return this.dataset[name.slice(5).replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase())]??null;return this.attributes.get(name)??null;}
    hasAttribute(name) {return this.getAttribute(name)!==null;}
    querySelector(selector) {const parts=selector.split(" ");return descendants(this).find(node=>{if(!matches(node,parts.at(-1)))return false;let ancestor=node.parent;for(let i=parts.length-2;i>=0;i--){while(ancestor && !matches(ancestor,parts[i]))ancestor=ancestor.parent;if(!ancestor)return false;ancestor=ancestor.parent;}return true;})??null;}
    addEventListener(name,listener) {this.listeners.set(name,[...(this.listeners.get(name)??[]),listener]);}
    dispatch(name,event) {for(const listener of this.listeners.get(name)??[])listener(event);}
    focus() {document.activeElement=this;}
    click() {if(!this.disabled){this.focus();this.dispatch("click",{target:this});}}
    showModal() {this.open=true;this.querySelector("button")?.focus();}
    close() {this.open=false;this.dispatch("close",{target:this});}
    scrollIntoView() {}
  }
  class Button extends Element {}
  class Select extends Element {}
  class Dialog extends Element {}
  document={activeElement:null,documentElement:new Element("html"),body:new Element("body"),createElement:tag=>new (tag==="button"?Button:tag==="select"?Select:tag==="dialog"?Dialog:Element)(tag),addEventListener:()=>{},querySelector:selector=>document.documentElement.querySelector(selector)};
  document.documentElement.append(document.body);
  const root=new Element("div");root.id="app";document.body.append(root);document.activeElement=document.body;
  const window={addEventListener:()=>{},webkit:{messageHandlers:{interlude:{postMessage:message=>messages.push(message)}}}};
  const math=Object.create(Math);math.random=()=>.999999;
  const storage={getItem:key=>{if(failures.read.has(key))throw new Error("Denied read");return stored.get(key)??null;},setItem:(key,value)=>{if(failures.write.has(key))throw new Error("Denied write");stored.set(key,value);},removeItem:key=>stored.delete(key)};
  vm.runInNewContext(source,{window,document,localStorage:storage,HTMLElement:Element,Element,HTMLButtonElement:Button,HTMLSelectElement:Select,HTMLDialogElement:Dialog,Math:math,Date,Intl,console,setTimeout:()=>1,clearTimeout:()=>{}},{timeout:1000});
  return {stored,messages,document,root,bridge:window.interlude,find:selector=>document.querySelector(selector),byText:text=>descendants(document.body).find(node=>node.tagName==="button" && node.textContent===text),text:()=>descendants(root).map(node=>node.textContent).join(" ")};
}

function fixtures() {
  const sudoku=makeSudoku();const entries=[...sudoku.clues];const cell=entries.indexOf(0);entries[cell]=sudoku.solution[cell];
  const common={sequence:null,memory:[],matched:[],lights:[],solved:false,math:null,pairs:null,thought:null,thoughtRevealed:false};
  const draw=drawQuiz(parseQuizDeck(null),0);
  return new Map([["interlude.activity","quiz"],["interlude.activeKind","quiz"],["interlude.theme","solarized-dark"],["interlude.colorMode","quiet"],["interlude.quizDeck",JSON.stringify(draw.deck)],["interlude.streak",'{"version":1,"days":[]}'],["interlude.round.sudoku",JSON.stringify({...common,kind:"sudoku",sudoku,entries,quiz:null})],["interlude.round.quiz",JSON.stringify({...common,kind:"quiz",sudoku:null,entries:[],quiz:draw.round})]]);
}

test("activity, Surprise me and reload preserve unfinished saves and keyboard focus", () => {
  const original=fixtures();
  const answered=JSON.parse(original.get("interlude.round.quiz"));answered.quiz.selected=0;answered.solved=true;original.set("interlude.round.quiz",JSON.stringify(answered));
  const app=harness(original,{read:new Set(),write:new Set()});app.bridge.update(working);assert.ok(app.find(".quiz-reveal"));
  app.find('[data-activity="sudoku"]').click();
  assert.equal(app.document.activeElement.getAttribute("data-activity"),"sudoku");
  app.find('[data-activity="quiz"]').click();
  assert.ok(app.find(".quiz-reveal"));
  app.find(".settings-button").click();app.byText("More games").click();app.byText("Surprise me").click();
  assert.equal(app.stored.get("interlude.round.sudoku"),original.get("interlude.round.sudoku"));
  assert.equal(app.stored.get("interlude.round.quiz"),original.get("interlude.round.quiz"));
  assert.equal(app.stored.get("interlude.streak"),original.get("interlude.streak"));
  assert.ok(app.find('[data-activity="sudoku"]').classList.contains("active"));
  const reloaded=harness(app.stored,{read:new Set(),write:new Set()});reloaded.bridge.update(idle);
  assert.ok(reloaded.find('[data-activity="sudoku"]').classList.contains("active"));
  assert.equal(reloaded.stored.get("interlude.round.sudoku"),original.get("interlude.round.sudoku"));
  reloaded.find(".settings-button").click();reloaded.find(".sheet-close").click();
  assert.ok(reloaded.document.activeElement.classList.contains("settings-button"));
  reloaded.bridge.update({...working,context:{...working.context,seconds:5},estimatedSeconds:5});
  assert.equal(reloaded.stored.get("interlude.round.sudoku"),original.get("interlude.round.sudoku"));
  reloaded.find(".skip").click();
  assert.ok(reloaded.find('[data-activity="sudoku"]').classList.contains("active"));
  assert.equal(reloaded.stored.get("interlude.round.quiz"),original.get("interlude.round.quiz"));
});

test("fresh quiz opens with the frog question and a failed multi-key save rolls back before retry", () => {
  const failures={read:new Set(),write:new Set(["interlude.quizDeck"])};
  const app=harness([] ,failures);app.bridge.update(idle);
  assert.ok(app.byText("Retry saving"));assert.equal(app.stored.size,0);assert.equal(app.find(".activity-nav"),null);
  failures.write.clear();app.byText("Retry saving").click();
  const saved=JSON.parse(app.stored.get("interlude.round.quiz"));
  assert.equal(saved.quiz.questionId,openingQuizQuestionId);assert.equal(saved.quiz.selected,null);
  assert.equal(JSON.parse(app.stored.get("interlude.quizDeck")).pending.length,19);
  assert.equal(app.stored.has("interlude.streak"),false);
});

test("startup preference recovery is scoped, durable and immune to arriving native updates", () => {
  for(const [key,invalid,repair] of [["interlude.theme","missing-theme","Use System theme"],["interlude.colorMode","invalid","Use standard colours"],["interlude.quizDeck","{","Reset question order"]]) {
    const original=fixtures();original.set(key,invalid);const failures={read:new Set([key]),write:new Set([key])};const app=harness(original,failures);
    app.bridge.update(working);assert.equal(app.messages.filter(message=>message.action==="ready").length,0);assert.ok(app.byText("Retry read"));assert.equal(app.byText(repair),undefined);
    assert.deepEqual([...app.stored],[...original]);failures.read.clear();app.byText("Retry read").click();assert.ok(app.byText(repair));app.byText(repair).click();
    assert.ok(app.byText("Retry saving"));app.bridge.update(idle);assert.ok(app.byText("Retry saving"));assert.deepEqual([...app.stored],[...original]);
    failures.write.clear();app.byText("Retry saving").click();assert.equal(app.messages.filter(message=>message.action==="ready").length,1);
    assert.deepEqual([...app.stored].filter(([other])=>other!==key),[...original].filter(([other])=>other!==key));
    const reloaded=harness(app.stored,{read:new Set(),write:new Set()});reloaded.bridge.update(idle);assert.ok(reloaded.find(".activity-nav"));
  }
});

test("denied game reads cannot reset unread progress; invalid saves require explicit successful repair", () => {
  const original=fixtures();const failures={read:new Set(["interlude.round.sudoku"]),write:new Set()};const app=harness(original,failures);app.bridge.update(working);app.find('[data-activity="sudoku"]').click();
  assert.ok(app.byText("Retry read"));assert.equal(app.byText("Start fresh Mini Sudoku"),undefined);assert.deepEqual([...app.stored].filter(([key])=>key.startsWith("interlude.round")),[...original].filter(([key])=>key.startsWith("interlude.round")));
  app.byText("Back to current activity").click();failures.read.clear();app.stored.set("interlude.round.sudoku","{");app.find('[data-activity="sudoku"]').click();assert.ok(app.byText("Start fresh Mini Sudoku"));
  failures.write.add("interlude.round.sudoku");app.byText("Start fresh Mini Sudoku").click();assert.ok(app.byText("Retry saving"));assert.equal(app.stored.get("interlude.round.sudoku"),"{");failures.write.clear();app.byText("Retry saving").click();
  assert.ok(app.find('[data-activity="sudoku"]').classList.contains("active"));assert.equal(app.stored.get("interlude.round.quiz"),original.get("interlude.round.quiz"));assert.equal(app.stored.get("interlude.streak"),original.get("interlude.streak"));
});

test("terminal/mixed status and visibility receipts follow the actual native surface", () => {
  const app=harness(fixtures(),{read:new Set(),write:new Set()});app.bridge.update({...working,status:"attention",activeCount:2,waitingCount:1});assert.equal(app.find(".work-label").textContent,"Codex is waiting");assert.equal(app.find(".ready-prompt").hidden,true);
  const ready={...idle,status:"ready",notice:{session:"fixture",turn:"one"},pendingCount:1};app.bridge.update(ready);assert.equal(app.messages.filter(message=>message.action==="ready-visible").length,0);app.bridge.setSurfaceVisible(true);assert.equal(app.messages.filter(message=>message.action==="ready-visible").length,1);app.bridge.setSurfaceVisible(false);app.bridge.setSurfaceVisible(true);assert.equal(app.messages.filter(message=>message.action==="ready-visible").length,2);
  app.bridge.update(idle);assert.equal(app.find(".work-label").textContent,"No tracked Codex work");assert.equal(app.find(".ready-prompt").hidden,true);
});


test("Ready buttons bind their explicit action to the current completion without an exposure receipt", () => {
  const app = harness(fixtures(), { read: new Set(), write: new Set() });
  const notice = { session: "fixture", turn: "completed" };
  app.bridge.update({ ...idle, status: "ready", notice, pendingCount: 1 });
  assert.equal(app.messages.filter(message => message.action === "ready-visible").length, 0);
  app.byText("Switch to Codex").click();
  assert.deepEqual(JSON.parse(JSON.stringify(app.messages.at(-1))), { action: "return-ready", ...notice });
  app.byText("Keep playing").click();
  assert.deepEqual(JSON.parse(JSON.stringify(app.messages.at(-1))), { action: "acknowledge-ready", ...notice });
  app.bridge.update(working);
  assert.equal(app.find(".ready-prompt").hidden, true);
});

test("question notices persist during async work, return without acknowledging Ready, and clear after an answer", () => {
  const saved = fixtures();
  const app = harness(saved, { read: new Set(), write: new Set() });
  const notice = {session:"question-chat",turn:"one",kind:"async-question"};
  const pending = {...working,status:"attention",inputCount:1,inputNotice:notice};
  app.bridge.update(pending);
  assert.equal(app.find(".question-prompt").hidden, false);
  assert.equal(app.find(".ready-slot").hidden, false);
  assert.equal(app.find(".question-title").textContent, "Codex has questions");
  assert.equal(app.find(".work-label").textContent, "Codex has questions");
  assert.equal(app.find(".ready-prompt").hidden, true);
  app.bridge.setSurfaceVisible(true);
  assert.equal(app.messages.filter(message=>message.action==="input-visible").length, 1);
  app.bridge.update(pending);
  assert.equal(app.find(".question-prompt").hidden, false);
  app.byText("Answer in Codex").click();
  assert.deepEqual(JSON.parse(JSON.stringify(app.messages.at(-1))), {action:"answer-questions",session:notice.session,turn:notice.turn});
  assert.equal(app.find(".question-prompt").hidden, false);
  assert.equal(app.messages.some(message=>message.action==="acknowledge-ready"), false);
  app.bridge.update({...pending,inputNotice:{...notice,kind:"approval"},inputCount:2});
  assert.equal(app.find(".question-title").textContent, "Codex needs your input");
  assert.ok(app.byText("Review in Codex"));
  app.bridge.update(working);
  assert.equal(app.find(".question-prompt").hidden, true);
  assert.equal(app.find(".ready-slot").hidden, true);
  app.bridge.update({...idle,status:"ready",notice:{session:"question-chat",turn:"one"},pendingCount:1});
  assert.equal(app.find(".ready-prompt").hidden, false);
  assert.equal(app.find(".question-prompt").hidden, true);
  assert.equal(app.stored.get("interlude.round.sudoku"), saved.get("interlude.round.sudoku"));
});
