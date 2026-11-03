import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {AegisController} from '../src/core/controller.mjs';
import {AegisStateStore} from '../../../../src/state/store.mjs';
import {startAuthorizedLabFixture} from '../../../../src/core/lab-fixture.mjs';
import {verifyAcceptance,verifyAdmission} from '../../../../src/core/gates.mjs';
import {parseReview} from '../src/core/review.mjs';
import {createWebServer} from '../src/web/server.mjs';
import {createEventBus} from '@earendil-works/pi-coding-agent';
function root(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'aegis-pi-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
async function fixture(t,{reject=false,malformed=false,noEvidence=false}={}) {
 const dir=root(t),store=new AegisStateStore({rootDir:dir});
 const c=new AegisController({store,rootDir:dir});
 c.fixture=await startAuthorizedLabFixture(store.runDir);
 await c._startToolBridgeServer(); await c._writeRuntimeAgentsAndTools();
 t.after(()=>c.shutdown());
 const key=(role)=>[...c.toolCapabilities].find(([,v])=>v.endpoints.includes(role))[0];
 c.call=async(endpoint,args={})=> {
  const res=await fetch(c.toolServerUrl+endpoint,{method:'POST',headers:{authorization:'Bearer '+key(endpoint),'content-type':'application/json'},body:JSON.stringify(args)});
  const data=await res.json();if(!res.ok)throw new Error(data.error);return data;
 };
 c.calls=[];
 c.delegateRole=async(role,prompt)=> {
  c.calls.push(role);
  if(role==='aegis-verifier') {
   if(malformed)return {text:'looks good'};
   const ids=prompt.match(/source ID: ([^.]+)/)[1].split(', ');
   const checked=[];
   for(const id of ids)checked.push((await c.call('/verify-evidence',{evidenceId:id})).verifierEvidenceId);
   return {text:JSON.stringify({verdict:reject?'REJECT':'ACCEPT',reason:reject?'evidence insufficient':'observations supported',evidenceIds:[...ids,...checked]})};
  }
  if(noEvidence)return {text:'done'};
  const endpoint={'aegis-discovery':'/http-inspect','aegis-pentest':'/pentest-probe','aegis-incident':'/log-analyze'}[role];
  const data=await c.call(endpoint,role==='aegis-discovery'?{path:'/api/orders/2001'}:{});
  return {text:`Observed evidence ${data.evidenceId}`};
 };
 let listener;
 c.session={subscribe(fn){listener=fn;return ()=>{};},async prompt(){listener({type:'message_end',message:{role:'assistant',content:[{type:'text',text:'Summary '+store.state.blackboard.evidence.filter(e=>e.kind!=='independent-recheck').map(e=>e.id).join(' ')}]}});},async waitForIdle(){},dispose(){}};
 return c;
}
test('complete fixed demo with actual HTTP, log files and independent replays',async t=> {
 const c=await fixture(t);await c.startInvestigation('');
 assert.equal(c.store.state.status,'COMPLETED',JSON.stringify(c.store.state.bannerAlert));
 assert.ok(c.store.state.tasks.every(t=>t.status==='VERIFIED'));
 assert.equal(c.store.state.blackboard.findings.length,1);
 assert.ok(fs.existsSync(path.join(c.store.runDir,'report.md')));
});
test('rejected review blocks downstream and never creates a finding',async t=> {
 const c=await fixture(t,{reject:true});await c.startInvestigation('');
 assert.equal(c.store.state.status,'FAILED');assert.equal(c.store.state.blackboard.findings.length,0);
 assert.ok(!c.calls.includes('aegis-pentest'));assert.equal(c.store.getTask('T2').status,'BLOCKED');
});
test('malformed verifier output fails closed',async t=> {
 const c=await fixture(t,{malformed:true});await c.startInvestigation('');assert.equal(c.store.state.status,'FAILED');assert.equal(c.store.state.blackboard.findings.length,0);
});
test('worker claim without tool evidence cannot pass',async t=> {
 const c=await fixture(t,{noEvidence:true});await c.startInvestigation('');assert.equal(c.store.state.status,'FAILED');assert.equal(c.store.state.blackboard.findings.length,0);
});
test('external targets are not silently authorized or redirected to fixture',async t=> {
 const c=await fixture(t);await c.startInvestigation('check https://example.com');assert.equal(c.store.state.status,'FAILED');assert.equal(c.calls.length,0);assert.equal(c.store.state.scope.authorized,false);
});
test('bridge enforces authentication, per-role tools and endpoint allowlist',async t=> {
 const c=await fixture(t);c.store.setStatus('RUNNING');
 const unauthorized=await fetch(c.toolServerUrl+'/http-inspect',{method:'POST'});assert.equal(unauthorized.status,401);
 const key=[...c.toolCapabilities].find(([,v])=>v.taskId==='T3')[0];
 const denied=await fetch(c.toolServerUrl+'/http-inspect',{method:'POST',headers:{authorization:'Bearer '+key}});assert.equal(denied.status,403);
 await assert.rejects(c.call('/http-inspect',{path:'/outside'}),/scope/);
});
test('tampered evidence, absent reviewer and missing dependency fail acceptance',t=> {
 const store=new AegisStateStore({rootDir:root(t)});store.setScope({authorized:true});store.upsertTask({id:'T1',dependsOn:[]});
 const ev=store.recordToolEvidence({role:'worker',taskId:'T1',tool:'test',kind:'http-observation',summary:'observed',rawContent:'original',ext:'txt'});
 assert.equal(verifyAcceptance(store,'T1',{workerText:ev.id}).ok,false);
 fs.writeFileSync(ev.filePath,'tampered');assert.equal(verifyAcceptance(store,'T1',{workerText:ev.id,verifierAccepted:true}).ok,false);
 store.upsertTask({id:'T2',dependsOn:['T1']});assert.equal(verifyAdmission(store,store.getTask('T2')).waitingDeps,true);
});
test('structured review parser rejects ambiguous or missing fields',()=> {
 assert.throws(()=>parseReview('ACCEPT'));assert.throws(()=>parseReview('{"verdict":"ACCEPT"}'));
 assert.equal(parseReview('```json\n{"verdict":"REVISE","reason":"need replay","evidenceIds":[]}\n```').verdict,'REVISE');
});
test('Pi response adapter consumes result.text and rejects non-completed statuses',async t=> {
 const store=new AegisStateStore({rootDir:root(t)}),c=new AegisController({store});c.events=createEventBus();
 let status='completed';
 c.events.on('prompt-template:subagent:request',request=>queueMicrotask(()=>c.events.emit('prompt-template:subagent:response',{...request,status,result:{kind:'text',text:'real protocol'}})));
 assert.equal((await c.delegateRole('test','task')).text,'real protocol');status='acceptance_failed';await assert.rejects(c.delegateRole('test','task'));
});
test('cancel propagates SDK cancel event and releases pending delegation',async t=> {
 const c=new AegisController({store:new AegisStateStore({rootDir:root(t)})});c.events=createEventBus();let request,cancel;
 c.events.on('prompt-template:subagent:request',r=>request=r);c.events.on('prompt-template:subagent:cancel',r=>cancel=r);
 const promise=c.delegateRole('test','task');await new Promise(r=>setImmediate(r));c.cancelRun();await assert.rejects(promise,/CANCELLED/);assert.equal(cancel.requestId,request.requestId);assert.equal(c.pendingDelegates.size,0);
});
test('web API requires session, enforces origin, prevents duplicate start and shares controller actions',async t=> {
 let finish;const calls=[];
 const app=await createWebServer({rootDir:root(t),controllerFactory:async store=>({async init(){},async startInvestigation(){store.setStatus('RUNNING');await new Promise(r=>finish=r);},pauseRun(){calls.push('pause');return {ok:true};},cancelRun(){calls.push('cancel');store.setStatus('CANCELLED');finish?.();return {ok:true};},async shutdown(){}})});
 await new Promise(r=>app.server.listen(0,'127.0.0.1',r));t.after(()=>app.close());
 const base=`http://127.0.0.1:${app.server.address().port}`;
 assert.equal((await fetch(base+'/api/state')).status,403);
 const page=await fetch(base);assert.match(await page.text(),/Aegis/);const cookie=page.headers.get('set-cookie').split(';')[0];
 const action=async(action,origin=base)=>fetch(base+'/api/action',{method:'POST',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify({action})});
 assert.equal((await action('start','https://foreign.invalid')).status,403);
 assert.equal((await action('start')).status,202);await new Promise(r=>setImmediate(r));assert.equal((await action('start')).status,409);
 assert.equal((await action('pause')).status,200);assert.equal((await action('cancel')).status,200);assert.deepEqual(calls,['pause','cancel']);
});


test('generated runtime roles resolve to their own Pi tool extension',async t=> {
 const c=await fixture(t);
 const {resolveSubagentLaunchContract}=await import('pi-subagents/preflight');
 for(const name of ['aegis-discovery','aegis-pentest','aegis-incident','aegis-verifier']) {
  const contract=await resolveSubagentLaunchContract({agent:name,cwd:c.store.runDir,agentScope:'both',availableModels:[{provider:'deepseek',id:'deepseek-flash'}]});
  assert.equal(contract.ok,true,JSON.stringify(contract));
  assert.ok(contract.contract.agent.filePath.includes(c.store.runDir));
 }
});

test('summary failure produces a failed partial report, never a canned successful conclusion',async t=> {
 const c=await fixture(t);c.session.prompt=async()=>{throw new Error('model unavailable');};await c.startInvestigation('');
 assert.equal(c.store.state.status,'FAILED');
 const report=fs.readFileSync(path.join(c.store.runDir,'report.md'),'utf8');assert.match(report,/FAILED/);
 assert.notEqual(c.store.getTask('T4').status,'VERIFIED');
});
test('cancelled workflow cannot be promoted by late worker replies',async t=> {
 const c=await fixture(t);let release;const barrier=new Promise(r=>release=r);const old=c.delegateRole;
 c.delegateRole=async(...args)=>{await barrier;await c._waitIfPaused();return old(...args);};
 const promise=c.startInvestigation('');await new Promise(r=>setImmediate(r));c.cancelRun();
 // Both workers are waiting; release them through a replacement that resolves immediately.
 c.delegateRole=old;release();await promise;
 // Cancelled state is retained regardless of late result checks.
 assert.equal(c.store.state.status,'CANCELLED');
});

test('review content and timestamp are persisted with their verdict',t=> {
 const store=new AegisStateStore({rootDir:root(t)});store.upsertTask({id:'T1',title:'检查订单接口',dependsOn:[]});
 const review=store.addReview({taskId:'T1',stage:'ADMISSION',reason:'范围已明确'});
 assert.match(review.content,/检查订单接口/);assert.ok(Number.isFinite(Date.parse(review.createdAt)));
 const state=JSON.parse(fs.readFileSync(path.join(store.runDir,'state.json'),'utf8'));assert.equal(state.blackboard.reviews[0].content,review.content);
});
