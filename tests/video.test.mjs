import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";

const source = await readFile(new URL("../dist/video.mjs", import.meta.url), "utf8");

/** Exercises the real video bridge with deterministic provider events and network deadlines. */
function playerHarness() {
  const messages = [];
  const timers = new Map();
  const elements = [];
  let timerId = 0;
  let options;
  let state = -1;
  let plays = 0;
  let pauses = 0;
  let volume = 0;
  let muted = true;
  let rate = 1;
  const player = {
    playVideo() { plays += 1; }, pauseVideo() { pauses += 1; },
    setVolume(value) { volume = value; }, getVolume() { return volume; },
    unMute() { muted = false; }, isMuted() { return muted; },
    setPlaybackRate(value) { rate = value; }, getPlaybackRate() { return rate; },
    getPlayerState() { return state; }, getCurrentTime() { return 30; }
  };
  const window = { addEventListener() {}, webkit: { messageHandlers: { video: { postMessage(message) { messages.push(message); } } } }, YT: { Player: class { constructor(id, settings) { assert.equal(id, "player"); options = settings; } } } };
  const document = { createElement(tag) { return { tag, addEventListener() {} }; }, getElementById() { return { replaceWith(frame) { elements.push(frame); } }; }, head: { append(script) { elements.push(script); } } };
  vm.runInNewContext(source, { window, document, URLSearchParams, setTimeout(callback, delay) { const id = ++timerId; timers.set(id, { callback, delay }); return id; }, clearTimeout(id) { timers.delete(id); } });
  return {
    window, messages, elements, timers,
    ready() { window.onYouTubeIframeAPIReady(); options.events.onReady({ target: player }); },
    state(value) { state = value; options.events.onStateChange({ target: player, data: value }); },
    expire() { const [id, timer] = timers.entries().next().value; timers.delete(id); timer.callback(); },
    stats() { return { plays, pauses, volume, muted, rate }; },
    blocked() { options.events.onAutoplayBlocked(); }
  };
}

test("embed loads alongside the API and playback keeps its initial sound and speed", () => {
  const app = playerHarness();
  assert.deepEqual(app.elements.map(element => element.tag), ["iframe", "script"]);
  const url = new URL(app.elements[0].src);
  assert.equal(url.origin, "https://www.youtube-nocookie.com");
  assert.equal(url.searchParams.get("autoplay"), "0");
  assert.equal(url.searchParams.get("origin"), "https://com.suhail.interlude");
  assert.match(app.elements[0].allow, /autoplay/);
  app.ready();
  assert.deepEqual(app.stats(), { plays: 0, pauses: 0, volume: 100, muted: false, rate: 2 });
  app.window.loopVideo.beginWork();
  app.state(3);
  assert.equal(app.timers.size, 1);
  app.state(1);
  assert.equal(app.timers.size, 0);
  assert.equal(app.messages.at(-1).action, "playing");
});

test("a ready player that never starts times out once and cannot recover behind the error UI", () => {
  const app = playerHarness();
  app.ready();
  app.window.loopVideo.beginWork();
  app.state(3);
  assert.equal([...app.timers.values()][0].delay, 15000);
  app.expire();
  assert.equal(app.messages.at(-1).code, "-4");
  assert.equal(app.stats().pauses, 1);
  app.state(1);
  app.window.loopVideo.resume();
  assert.equal(app.messages.at(-1).action, "error");
  assert.equal(app.stats().plays, 1);
  assert.equal(app.timers.size, 0);
});

test("hidden playback cancels buffering deadlines and user pause survives normal resume", () => {
  const app = playerHarness();
  app.ready();
  app.window.loopVideo.beginWork();
  app.state(3);
  app.window.loopVideo.suspend();
  app.state(2);
  assert.equal(app.timers.size, 0);
  app.window.loopVideo.resume();
  assert.equal(app.timers.size, 1);
  app.state(1);
  app.state(2);
  const plays = app.stats().plays;
  app.window.loopVideo.suspend();
  app.window.loopVideo.resume();
  assert.equal(app.stats().plays, plays);
  app.window.loopVideo.beginWork();
  assert.equal(app.stats().plays, plays + 1);
});

test("connection and autoplay failures report actionable errors", () => {
  const connection = playerHarness();
  connection.expire();
  assert.equal(connection.messages.at(-1).code, "-3");
  connection.ready();
  assert.equal(connection.messages.filter(message => message.action === "error").length, 1);
  assert.equal(connection.messages.some(message => message.action === "ready"), false);
  const blocked = playerHarness();
  blocked.ready();
  blocked.window.loopVideo.beginWork();
  blocked.blocked();
  assert.equal(blocked.messages.at(-1).code, "-5");
  assert.equal(blocked.timers.size, 0);
});
