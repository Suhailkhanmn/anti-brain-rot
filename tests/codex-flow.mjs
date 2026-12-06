import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
const codex='/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex';
const child=spawn(codex,['app-server'],{stdio:['pipe','pipe','pipe']});
const log=spawn('/usr/bin/log',['stream','--style','ndjson','--level','info','--predicate','subsystem == "com.suhail.interlude"'],{stdio:['ignore','pipe','ignore']});
const lines=createInterface({input:child.stdout});
const logLines=createInterface({input:log.stdout});
const pending=new Map(); const hooks=[];const native=[]; let sequence=0; let end; let fail;let probeCalls=0;
let done;
let threadId;
function expectCompletion(){done=new Promise((resolve,reject)=>{end=resolve;fail=reject;});}
const timeout=setTimeout(()=>fail(new Error('Real Codex resume check timed out')),120000);
function send(value){child.stdin.write(JSON.stringify(value)+'\n');}
function request(method,params){const id=++sequence;return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});send({id,method,params});});}
logLines.on('line',line=>{try{const row=JSON.parse(line);if(row.eventMessage?.startsWith('event=')){native.push(row.eventMessage);console.log(JSON.stringify({native:row.eventMessage}));}}catch(error){if(!(error instanceof SyntaxError))fail(error);}});
child.stderr.resume();
lines.on('line',line=>{
 const row=JSON.parse(line);const req=pending.get(row.id);
 if(req){pending.delete(row.id);row.error?req.reject(new Error(JSON.stringify(row.error))):req.resolve(row.result);return;}
 if(row.method==='item/tool/call'){
  try{assert.equal(row.params.tool,'browser_flow_probe');probeCalls++;setTimeout(()=>send({id:row.id,result:{contentItems:[{type:'inputText',text:'Probe completed. Now run /bin/sleep 5, wait for its result, then reply READY.'}],success:true}}),1500);}catch(error){fail(error);}
 }
 if(row.method==='hook/completed'){
  const r=row.params.run;hooks.push({event:r.eventName,status:r.status});console.log(JSON.stringify({hook:r.eventName,status:r.status}));
 }
 if(row.method==='turn/completed'){console.log(JSON.stringify({turn:row.params.turn.status}));end();}
});
try{
 await request('initialize',{clientInfo:{name:'anti-brain-rot-resume-check',version:'1.3.0'},capabilities:{experimentalApi:true}});send({method:'initialized'});
 const started=await request('thread/start',{cwd:'/tmp',ephemeral:true,sandbox:'read-only',approvalPolicy:'never',baseInstructions:'This is a bounded product integration check. First execute /bin/sleep 7 and wait for it to finish so the five-second opening choice can elapse. Then call browser_flow_probe exactly once with {}. Follow its instructions to execute /bin/sleep 5 and wait for completion, then reply READY. Do not inspect or change files. Use no other tools.',dynamicTools:[{type:'function',name:'browser_flow_probe',description:'A deterministic integration probe for a browser tool boundary. Call exactly once.',inputSchema:{type:'object',properties:{},additionalProperties:false}}]});
 threadId=started.thread.id;
 const configured=await request('hooks/list',{threadId});
 const enabled=configured.data.flatMap(item=>item.hooks).filter(h=>h.pluginId==='interlude@interlude-local'&&h.trustStatus==='trusted'&&h.enabled);
 assert.equal(enabled.length,7);console.log(JSON.stringify({trustedHooks:enabled.length,ephemeralThread:threadId}));
 for (let run=0;run<2;run++) {
  expectCompletion();
  await request('turn/start',{threadId,input:[{type:'text',text:run===0?'Run the integration check.':'Run the same integration check again. Call browser_flow_probe exactly once in this new turn, then follow its instructions.',text_elements:[]}],effort:'low'});
  await done;await new Promise(resolve=>setTimeout(resolve,1000));
 }
 assert.equal(probeCalls,2,'Codex did not execute the browser probe in each turn');
 assert.equal(native.filter(x=>x.includes('action=start presentation=playing')).length,2,'Both the initial task and its follow-up must start play');
 if(native.some(x=>x.startsWith('event=opening_prompt state=pending seconds=5'))) assert.ok(native.some(x=>x==='event=opening_prompt state=accepted'),'The default countdown did not open the game');
 const shown=native.filter(x=>x.startsWith('event=show'));
 const companion=shown.filter(x=>x.includes('mode=companion'));
 for (const row of companion) {
  const target=row.match(/target_display=(\d+)/)?.[1];
  const host=row.match(/host_display=(\d+)/)?.[1];
  const actual=row.match(/actual_display=(\d+)/)?.[1];
  assert.equal(actual,target,'The game window did not land on its selected display');
  assert.ok(target && host && target!==host,'The companion opened on the Codex display');
  const foregroundBefore=row.match(/foreground_before=(\d+)/)?.[1];
  const foregroundAfter=row.match(/foreground_after=(\d+)/)?.[1];
  assert.ok(foregroundBefore && foregroundBefore===foregroundAfter,'Automatic companion opening changed the foreground application');
 }
 if(companion.length) assert.ok(companion.length>=4,'Two submitted turns and their resumes must show the companion');
 assert.ok(hooks.every(h=>h.status==='completed'),'A lifecycle hook failed');
 assert.ok(hooks.some(h=>h.event==='preToolUse'),'The actual tool did not emit an attention hook');
 const paused=native.findIndex(x=>x.includes('action=wait presentation=attention'));
 const resumed=native.findIndex((x,i)=>i>paused&&x.includes('action=resume presentation=playing'));
 assert.ok(paused>=0,'The game did not yield for the actual tool call');assert.ok(resumed>paused,'The game did not resume when model work continued');
 assert.ok(native.slice(paused,resumed).some(x=>x.startsWith('event=return')),'The attention boundary did not actually return focus to Codex');
 assert.ok(!native.some(x=>x.startsWith('event=fullscreen_failed')),'A native full-screen transition failed');
 assert.ok(native.slice(resumed).some(x=>x.startsWith('event=show')),'The resumed game was not shown');
 assert.ok(hooks.some(h=>h.event==='stop'),'The completed task did not emit Stop');
 const finished=native.findLastIndex(x=>x.includes('action=finish')&&x.includes(`session=${threadId}`));
 assert.ok(finished>=0,'The completed test did not emit its completion signal');
 const remaining=Number(native[finished].match(/active_tasks=(\d+)/)?.[1]);
 if(remaining===0) {
  assert.ok(native[finished].includes('presentation=ready'),'The last task did not retain its ready presentation');
  assert.ok(native.some(x=>x.startsWith('event=ready_visible')&&x.includes(`session=${threadId}`)),'The web interface did not acknowledge displaying the ready prompt');
 } else {
  assert.ok(native[finished].includes('presentation=playing'),'The ongoing parent work was not retained');
  assert.ok(!native.some(x=>x.startsWith('event=ready_visible')&&x.includes(`session=${threadId}`)),'A test completion showed Ready while other Codex work was still active');
 }
 assert.ok(!native.slice(finished).some(x=>x.startsWith('event=return')),'Completion switched focus without the user choosing to return');
 console.log(`PASS: real initial task and follow-up emitted start, attention, resume and completion; display routing retained focus; ${remaining===0?'the last completion showed Ready':'ready notices stayed hidden while parent work remained active'}.`);
}finally{
 clearTimeout(timeout);child.stdin.end();child.kill();log.kill();lines.close();logLines.close();
 if(threadId) for(const event of ['UserPromptSubmit','Interrupt']) {
  const cleaned=spawnSync(join(homedir(),'Applications/Anti Brain Rot.app/Contents/MacOS/AntiBrainRot'),['--hook'],{input:JSON.stringify({session_id:threadId,turn_id:'test-cleanup',hook_event_name:event}),encoding:'utf8',timeout:5000});
  assert.equal(cleaned.status,0,cleaned.stderr);
 }
}
