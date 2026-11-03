// Browser-only acceptance fixtures; no model calls, no production data mutation.
// Install Playwright separately, or set AEGIS_QA_MODULES to its node_modules directory.
import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createWebServer} from '../src/web/server.mjs';
const require=createRequire(import.meta.url);
const {chromium}=require(require.resolve('playwright',{paths:[process.env.AEGIS_QA_MODULES||process.cwd()]}));
const output=path.resolve('runs/visual-qa');fs.mkdirSync(output,{recursive:true});
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'aegis-browser-qa-'));
const app=await createWebServer({rootDir:temp});
await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({headless:true,...(process.env.AEGIS_QA_BROWSER?{executablePath:process.env.AEGIS_QA_BROWSER}:{})});
const checks=[],errors=[];
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
 page.on('pageerror',e=>errors.push(e.message));
 const url=`http://127.0.0.1:${app.server.address().port}`;
 await page.goto(url);await page.waitForFunction(()=>document.getElementById('status').textContent==='待开始');
 assert.equal(await page.locator('[data-action=start]').isEnabled(),true);
 for(const action of ['pause','resume','cancel','steer'])assert.equal(await page.locator(`[data-action=${action}]`).isEnabled(),false);
 checks.push('idle action availability');
 await page.screenshot({path:path.join(output,'desktop-idle.png'),fullPage:true});
 const initial=await (await page.request.get(url+'/api/state')).json();
 let state=structuredClone(initial);state.running=true;state.initialized=true;state.state.status='RUNNING';
 state.state.tasks=[
  {id:'T1',title:'订单接口访问观察',role:'aegis-discovery',dependsOn:[],status:'VERIFIED',progress:'证据与独立复核通过'},
  {id:'T2',title:'管理接口边界验证与访问控制证据核对',role:'aegis-pentest',dependsOn:['T1'],status:'TOOL_RUNNING',progress:'正在检查响应状态与原始内容，完成后交由独立复核员判断。'},
  {id:'T3',title:'长日志分析 '+ '异常访问时间线'.repeat(8),role:'aegis-incident',dependsOn:[],status:'WAITING_DEPS',progress:'等待所需证据，尚未得出结论。'},
 ];
 state.state.blackboard.evidence=[{id:'E1',summary:'未携带凭据读取演示订单接口的原始响应记录',role:'aegis-discovery',tool:'aegis_http_inspect'},{id:'E2',summary:'独立重放观察与原始证据比对',role:'aegis-verifier',tool:'aegis_verify_evidence'}];
 state.state.blackboard.reviews=[{taskId:'T1',stage:'ACCEPTANCE',createdAt:'2026-11-03T03:00:00Z',content:'检查订单接口原始响应、SHA-256 与独立重放记录。',evidenceIds:['E1','E2'],verdict:'PASS',reason:'已核对原始响应与独立重放结果。'},{taskId:'T2',stage:'ACCEPTANCE',createdAt:'2026-11-03T03:01:15Z',content:'核对管理接口边界与当前结论是否具有足够证据。',evidenceIds:['E2'],verdict:'REJECT',reason:'验收样例：证据不足，要求补查，不能视为确认发现。'}];
 state.state.blackboard.findings=[{id:'F1',title:'演示订单接口未鉴权返回私有数据',text:'仅用于视觉验收的示例结论，不是真实模型运行结果。',evidenceIds:['E1','E2']}];
 state.state.blackboard.hypotheses=[{id:'H1',text:'管理接口是否存在其他访问路径仍待验证。',evidenceIds:[]}];
 await page.route('**/api/state',route=>route.fulfill({json:state}));
 await page.route('**/api/evidence?*',route=>route.fulfill({json:{content:'VISUAL QA FIXTURE\nGET /api/orders/2001\nHTTP/1.1 200\n<script>window.untrustedExecuted=true</script>\n'+ 'long_evidence_token_'.repeat(30)}}));
 await page.waitForFunction(()=>document.querySelectorAll('#tasks tr').length===3);
 assert.equal(await page.locator('#completion-percent').textContent(),'33%');
 assert.match(await page.locator('#reviews').textContent(),/审查内容：检查订单接口/);
 assert.match(await page.locator('#reviews time').first().textContent(),/11:00:00/);
 checks.push('review content, Beijing time, and verified completion percentage');
 await page.locator('[data-evidence=E1]').click();await page.waitForFunction(()=>document.getElementById('content').textContent.includes('VISUAL QA'));
 assert.equal(await page.evaluate(()=>window.untrustedExecuted),undefined);checks.push('evidence rendered as text');
 await page.screenshot({path:path.join(output,'desktop-populated.png'),fullPage:true});
 await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:path.join(output,'desktop-preview.png')});
 for(const width of [390,768,1440]){
  await page.setViewportSize({width,height:900});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`horizontal overflow at ${width}`);
  await page.screenshot({path:path.join(output,`populated-${width}.png`),fullPage:true});
 }
 checks.push('no horizontal overflow at 390, 768, 1440');
 await page.setViewportSize({width:390,height:844});
 await page.route('**/api/action',route=>{
  const {action}=route.request().postDataJSON();
  if(action==='steer')return route.fulfill({json:{ok:false,message:'验收样例：任务已结束，不能提交指导。'}});
  if(action==='pause')state.state.status='PAUSED';
  if(action==='resume')state.state.status='RUNNING';
  if(action==='cancel'){state.state.status='CANCELLED';state.running=false;}
  return route.fulfill({json:{ok:true}});
 });
 await page.locator('[data-action=pause]').click();await page.waitForFunction(()=>document.getElementById('status').textContent==='已暂停');
 assert.equal(await page.locator('[data-action=resume]').isEnabled(),true);assert.equal(await page.locator('[data-action=start]').isEnabled(),false);
 await page.screenshot({path:path.join(output,'mobile-paused.png'),fullPage:true});checks.push('pause and resume states');
 await page.locator('#taskId').fill('T2');await page.locator('#note').fill('核对返回状态');await page.locator('[data-action=steer]').click();
 await page.waitForFunction(()=>document.getElementById('error').textContent.includes('任务已结束'));checks.push('ok:false action shown as error');
 await page.locator('[data-action=resume]').click();await page.waitForFunction(()=>document.getElementById('status').textContent==='执行中');
 await page.locator('[data-action=cancel]').click();await page.waitForFunction(()=>document.getElementById('status').textContent==='已取消');
 assert.equal(await page.locator('[data-action=cancel]').isEnabled(),false);assert.equal(await page.locator('[data-action=new_run]').isEnabled(),true);checks.push('cancel state controls');
 state.state.status='FAILED';state.state.bannerAlert={message:'验收样例：独立复核拒绝，后续任务已阻塞。'};
 state.state.tasks[1].status='REJECTED';state.state.tasks[1].progress='证据不足，复核拒绝，未确认该问题。';state.state.tasks[2].status='BLOCKED';state.state.tasks[2].progress='本轮已停止，后续工作未完成。';
 await page.waitForFunction(()=>document.getElementById('status').textContent==='运行失败');
 await page.screenshot({path:path.join(output,'mobile-failed.png'),fullPage:true});
 await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:path.join(output,'desktop-failed.png'),fullPage:true});
 assert.deepEqual(errors,[]);checks.push('no browser script errors');
 fs.writeFileSync(path.join(output,'result.json'),JSON.stringify({passed:true,checks,errors,fixtureOnly:true},null,2));
 console.log(JSON.stringify({passed:true,checks,errors,output}));
}finally{await browser.close();await app.close();fs.rmSync(temp,{recursive:true,force:true});}
