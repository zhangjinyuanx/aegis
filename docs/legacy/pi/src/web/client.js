const $ = id => document.getElementById(id);
const statusNames = {IDLE:'待开始',RUNNING:'执行中',PAUSED:'已暂停',COMPLETED:'已完成',CANCELLED:'已取消',FAILED:'运行失败',VERIFIED:'复核通过',REJECTED:'未通过',READY:'待执行',WAITING_DEPS:'等待依赖',TOOL_RUNNING:'工具执行中',PENDING_ACCEPTANCE:'待复核',PENDING_ADMISSION:'待准入',POSSIBLE_STALL:'疑似停滞',BLOCKED:'已阻塞',TIMEOUT_STOP:'已停止',PENDING:'等待中'};
const roleNames = {'aegis-discovery':'接口观察员','aegis-pentest':'边界验证员','aegis-incident':'日志分析员','aegis-verifier':'独立复核员'};
const tone = s => ['FAILED','REJECT','REJECTED','BLOCKED'].includes(s)?'bad':['VERIFIED','COMPLETED','ACCEPT','PASS'].includes(s)?'good':['PAUSED','POSSIBLE_STALL','REVISE','CANCELLED'].includes(s)?'warn':'neutral';
const signatures = new Map();
const reviewStages={ADMISSION:'准入审查',ACCEPTANCE:'结果验收',FINAL:'报告终审'};
const reviewClock=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
let latest = null, busy = false, connected = false, actionError = '', transportError = '', selected = null, selectedRun = null, viewRequest = 0;
function node(tag,text,className){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(className)e.className=className;return e;}
function empty(text){return node('p',text,'empty');}
function replace(id,value,build){const sig=JSON.stringify(value);if(signatures.get(id)===sig)return;signatures.set(id,sig);$(id).replaceChildren(...build());}
async function api(url,options){const r=await fetch(url,options);const data=await r.json();if(!r.ok || data.ok===false)throw new Error(data.error||data.message||r.statusText);return data;}
function controls(){const s=latest?.state, running=Boolean(latest?.running), initialized=Boolean(latest?.initialized),active=running&&initialized&&['RUNNING','PAUSED'].includes(s?.status);
 const allow={start:!running&&s?.status==='IDLE',pause:active&&s?.status==='RUNNING',resume:active&&s?.status==='PAUSED',cancel:active,new_run:!running,report:Boolean(s?.tasks.length),steer:active};
 for(const b of document.querySelectorAll('[data-action]'))b.disabled=!connected||busy||!allow[b.dataset.action];
 $('report').disabled=!connected||!s?.tasks.length;
 $('error').textContent=transportError||actionError||s?.bannerAlert?.message||'';
}
function render(data){latest=data;const s=data.state;
 if(selectedRun!==s.runId){selectedRun=s.runId;selected=null;viewRequest++;$('content').textContent='选择一项证据，查看其原始内容。';}
 $('status').textContent=data.running&&s.status==='IDLE'?'正在初始化':statusNames[s.status]||s.status;
 $('status').className='badge '+tone(s.status);$('run-id').textContent='运行编号 '+s.runId;
 $('connection').textContent='已连接本地服务';
 const verified=s.tasks.filter(t=>t.status==='VERIFIED').length;
 const percent=s.tasks.length?Math.round(verified/s.tasks.length*100):0;
 $('completion').value=percent;$('completion-percent').textContent=percent+'%';$('completion-detail').textContent=`已通过复核 ${verified} / ${s.tasks.length} 项`;
 for(const [id,value] of [['count-tasks',s.tasks.length],['count-verified',s.tasks.filter(t=>t.status==='VERIFIED').length],['count-evidence',s.blackboard.evidence.length],['count-findings',s.blackboard.findings.length]])$(id).textContent=value;
 replace('tasks',s.tasks,()=>s.tasks.length?s.tasks.map(t=>{const tr=node('tr');const values=[t.id+' · '+t.title,roleNames[t.role]||t.role,(t.dependsOn||[]).join('、')||'无',statusNames[t.status]||t.status,t.progress||'等待更新'];const labels=['任务','角色','依赖','状态','说明'];values.forEach((v,i)=>{const td=node('td');td.dataset.label=labels[i];td.append(i===3?node('span',v,'badge '+tone(t.status)):node('span',v));tr.append(td);});return tr;}):[(()=>{const tr=node('tr'),td=node('td','尚无任务，开始分析后将在这里展示任务图。','empty-row');td.colSpan=5;tr.append(td);return tr;})()]);
 replace('evidence',s.blackboard.evidence,()=>s.blackboard.evidence.length?s.blackboard.evidence.map(e=>{const b=node('button',e.id+' · '+e.summary);b.type='button';b.dataset.evidence=e.id;b.setAttribute('aria-pressed',String(selected===e.id));b.append(node('small',[roleNames[e.role]||e.role,e.tool].filter(Boolean).join(' · ')));b.onclick=()=>show(e.id);return b;}):[empty('尚无证据，工具执行后会显示原始记录。')]);
 replace('reviews',s.blackboard.reviews,()=>s.blackboard.reviews.length?s.blackboard.reviews.map(r=>{const el=node('div',undefined,'review');el.append(node('span',`${r.taskId||'全局'} · ${{PASS:'通过',ACCEPT:'接受',REJECT:'拒绝',REVISE:'需补查'}[r.verdict]||r.verdict}`,'badge '+tone(r.verdict)));
 const meta=node('div',undefined,'review-meta');meta.append(node('span',(reviewStages[r.stage]||'审查')+' · '));
 const date=r.createdAt?new Date(r.createdAt):null;const time=node('time',date&&!Number.isNaN(date.getTime())?reviewClock.format(date)+' 北京时间':'时间未记录');if(date&&!Number.isNaN(date.getTime()))time.dateTime=date.toISOString();meta.append(time);el.append(meta);
 el.append(node('p','审查内容：'+(r.content||r.targetRef||'旧记录未保存详细审查内容。'),'review-content'),node('p','结论依据：'+(r.reason||'未记录')));
 if(r.evidenceIds?.length)el.append(node('p','关联证据：'+r.evidenceIds.join('、'),'hint'));return el;}):[empty('尚无审查记录。')]);
 replace('findings',[s.blackboard.findings,s.blackboard.hypotheses],()=>{const items=[...s.blackboard.findings.map(f=>({...f,kind:'已确认'})),...s.blackboard.hypotheses.map(h=>({...h,kind:'待验假设'}))];return items.length?items.map(f=>{const el=node('div',undefined,'finding');el.append(node('span',f.kind,'badge '+(f.kind==='已确认'?'good':'warn')),node('strong',f.id+(f.title?' · '+f.title:'')),node('p',f.text),node('p','证据：'+((f.evidenceIds||[]).join('、')||'尚无关联证据'),'hint'));return el;}):[empty('暂无确认发现或待验假设，分析完成后会分开展示。')];});
 controls();
}
async function poll(){try{const data=await api('/api/state');connected=true;transportError='';render(data);}catch(e){connected=false;$('connection').textContent='连接中断，正在重试';transportError=e.message;controls();}}
async function show(id){const request=++viewRequest;try{const data=await api('/api/evidence?id='+encodeURIComponent(id));if(request!==viewRequest)return;selected=id;for(const b of $('evidence').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.evidence===id));$('content').textContent=(id==='REPORT'?'当前报告\n\n':id+' · 原始证据\n\n')+data.content;}catch(e){actionError=e.message;controls();}}
for(const b of document.querySelectorAll('[data-action]'))b.onclick=async()=>{if(busy)return;const action=b.dataset.action;if(action==='steer'&&(!$('taskId').value.trim()||!$('note').value.trim())){actionError='请填写任务编号和补充说明。';controls();return;}busy=true;actionError='';controls();try{await api('/api/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,goal:$('goal').value,taskId:$('taskId').value.trim(),note:$('note').value.trim()})});await poll();}catch(e){actionError=e.message;}finally{busy=false;controls();}};
$('report').onclick=()=>show('REPORT');
$('history').onclick=async()=>{const b=$('history');b.disabled=true;try{const {records}=await api('/api/history');$('history-list').replaceChildren(...(records.length?records.map(r=>{const button=node('button',(statusNames[r.status]||r.status)+' · '+r.runId);button.onclick=async()=>{const request=++viewRequest;try{const data=await api('/api/history-report?runId='+encodeURIComponent(r.runId));if(request!==viewRequest)return;$('content').textContent='历史报告 · '+r.runId+'\n\n'+data.content;$('content').scrollIntoView({behavior:'smooth',block:'center'});}catch(e){actionError=e.message;controls();}};return button;}):[empty('暂无历史运行记录。')]));}catch(e){actionError=e.message;controls();}finally{b.disabled=false;}};
controls();poll();setInterval(poll,1500);
