import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

const binary = join(homedir(), "Applications/Anti Brain Rot.app/Contents/MacOS/AntiBrainRot");

test("installed MCP server negotiates, exposes timing and rejects invalid estimates", () => {
  const requests = [
    { jsonrpc:"2.0", id:1, method:"initialize", params:{protocolVersion:"2025-03-26",clientInfo:{name:"interlude-smoke",version:"1"},capabilities:{}} },
    { jsonrpc:"2.0", method:"notifications/initialized", params:{} },
    { jsonrpc:"2.0", id:2, method:"tools/list", params:{} },
    { jsonrpc:"2.0", id:3, method:"tools/call", params:{name:"set_work_estimate",arguments:{session_id:"interlude-check",turn_id:"native-check",seconds:40}} },
    { jsonrpc:"2.0", id:4, method:"tools/call", params:{name:"set_work_estimate",arguments:{session_id:"interlude-check",turn_id:"native-check",seconds:-1}} },
    { jsonrpc:"2.0", id:5, method:"tools/call", params:{name:"set_work_estimate",arguments:{session_id:"bad/session",turn_id:"native-check",seconds:40}} }
  ];
  const result = spawnSync(binary,["--mcp"],{ input:requests.map(value=>JSON.stringify(value)).join("\n")+"\n",encoding:"utf8",timeout:10000 });
  assert.equal(result.status,0,result.stderr);
  const replies = result.stdout.trim().split("\n").map(line=>JSON.parse(line));
  assert.equal(replies.length,5);
  assert.equal(replies[0].result.protocolVersion,"2025-03-26");
  assert.equal(replies[1].result.tools[0].name,"set_work_estimate");
  assert.equal(replies[2].result.structuredContent.seconds,40);
  assert.equal(replies[3].result.isError,true);
  assert.equal(replies[4].result.isError,true);
});

test("native hook bridge sends start, attention, completion and interruption without changing task decisions", () => {
  for (const event of ["UserPromptSubmit","PermissionRequest","PreModelRequest","PreToolUse","PreModelRequest","Stop","Interrupt","SessionEnd"]) {
    const payload = {session_id:"interlude-check",turn_id:"native-check",hook_event_name:event};
    const result = spawnSync(binary,["--hook"],{input:JSON.stringify(payload),encoding:"utf8",timeout:5000});
    assert.equal(result.status,0,result.stderr);
    const reply = JSON.parse(result.stdout);
    assert.equal(reply.decision,undefined);
    assert.equal(reply.continue,undefined);
    if(event==="UserPromptSubmit") assert.match(reply.hookSpecificOutput.additionalContext,/native-check/);
  }
  for (const event of ["UserPromptSubmit", "Interrupt"]) {
    const result = spawnSync(binary,["--hook"],{input:JSON.stringify({session_id:"interlude-check",turn_id:"native-cleanup",hook_event_name:event}),encoding:"utf8",timeout:5000});
    assert.equal(result.status,0,result.stderr);
  }
});

test("invalid lifecycle input is rejected with an actionable error", () => {
  const result = spawnSync(binary,["--hook"],{input:JSON.stringify({session_id:"bad/session",turn_id:"native-check",hook_event_name:"UserPromptSubmit"}),encoding:"utf8",timeout:5000});
  assert.equal(result.status,1);
  assert.match(result.stderr,/session_id/);
});
