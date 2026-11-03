import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {AegisStateStore} from '../../../../../src/state/store.mjs';
import {generateRunReport} from '../../../../../src/report/generator.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
export async function createWebServer({rootDir=path.resolve(here,'../..'), controllerFactory}={}) {
  let store = new AegisStateStore({rootDir,runId:randomUUID()});
  let controller = null, running = false, initialized = false;
  const session = randomUUID();
  const json = (res,code,value)=> {res.writeHead(code,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});res.end(JSON.stringify(value));};
  const factory = controllerFactory || (async store=> {
    const {AegisController}=await import('../core/controller.mjs');
    return new AegisController({store,rootDir});
  });
  const server = http.createServer(async(req,res)=> {
    try {
      const address = server.address();
      const origin = `http://127.0.0.1:${address.port}`;
      if(req.headers.host !== `127.0.0.1:${address.port}`) return json(res,403,{error:'Invalid host'});
      const url = new URL(req.url,origin);
      if(req.method==='GET' && ['/', '/client.js'].includes(url.pathname)) {
        res.writeHead(200,{'content-type':url.pathname==='/'?'text/html; charset=utf-8':'text/javascript; charset=utf-8',
          'set-cookie':`aegis_session=${session}; HttpOnly; SameSite=Strict; Path=/`,
          'content-security-policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",'cache-control':'no-store'});
        return res.end(fs.readFileSync(path.join(here,url.pathname==='/'?'index.html':'client.js')));
      }
      if(req.headers.origin && req.headers.origin!==origin || req.headers['sec-fetch-site']==='cross-site' || !(req.headers.cookie||'').split(';').some(c=>c.trim()===`aegis_session=${session}`)) return json(res,403,{error:'Local session required'});
      if(req.method==='GET' && url.pathname==='/api/history') {
        const runs=path.join(rootDir,'runs');
        const records=fs.existsSync(runs)?fs.readdirSync(runs,{withFileTypes:true}).filter(e=>e.isDirectory() && /^[\w-]+$/.test(e.name)).map(e=> {
          try {const state=JSON.parse(fs.readFileSync(path.join(runs,e.name,'state.json'),'utf8'));return {runId:e.name,status:state.status,startedAt:state.startedAt};}catch{return null;}
        }).filter(Boolean).sort((a,b)=>b.startedAt.localeCompare(a.startedAt)).slice(0,30):[];
        return json(res,200,{records});
      }
      if(req.method==='GET' && url.pathname==='/api/history-report') {
        const id=url.searchParams.get('runId')||'';
        if(!/^[\w-]+$/.test(id))return json(res,400,{error:'Invalid run ID'});
        const file=path.join(rootDir,'runs',id,'report.md');
        return json(res,fs.existsSync(file)?200:404,fs.existsSync(file)?{content:fs.readFileSync(file,'utf8')}:{error:'报告不存在'});
      }
      if(req.method==='GET' && url.pathname==='/api/state') return json(res,200,{state:store.state,running,initialized});
      if(req.method==='GET' && url.pathname==='/api/evidence') {
        const id=url.searchParams.get('id');
        if(id==='REPORT') return json(res,200,{content:fs.existsSync(path.join(store.runDir,'report.md'))?fs.readFileSync(path.join(store.runDir,'report.md'),'utf8'):'报告尚未生成'});
        const ev=store.readEvidenceContent(id);
        return json(res,ev?200:404,ev?{...ev,content:ev.raw}:{error:'证据不存在'});
      }
      if(req.method==='POST' && url.pathname==='/api/action') {
        if(req.headers.origin!==origin) return json(res,403,{error:'Same-origin request required'});
        let body=''; for await(const chunk of req) {body+=chunk;if(Buffer.byteLength(body)>65536)return json(res,413,{error:'Request too large'});}
        const input=JSON.parse(body);
        if(input.action==='start') {
          if(running || store.state.status!=='IDLE') return json(res,409,{error:'请先结束运行并新建任务'});
          running=true;
          // Acknowledge immediately; state polling exposes initialization or runtime failures.
          Promise.resolve().then(async()=> {
            controller=await factory(store);
            await controller.init(); initialized=true;
            await controller.startInvestigation(String(input.goal||''));
          }).catch(err=>store.setStatus('FAILED',{level:'ERROR',message:err.message})).finally(()=>{running=false;});
          return json(res,202,{ok:true});
        }
        if(input.action==='new_run') {
          if(running) return json(res,409,{error:'运行尚未结束'});
          await controller?.shutdown();controller=null;initialized=false;
          store=new AegisStateStore({rootDir,runId:randomUUID()});
          return json(res,200,{ok:true});
        }
        if(input.action==='report') return json(res,200,{ok:true,report:generateRunReport(store)});
        if(!initialized) return json(res,409,{error:'控制器尚未就绪'});
        if(!running || !['RUNNING','PAUSED'].includes(store.state.status)) return json(res,409,{error:'没有活动任务'});
        if(input.action==='pause') return json(res,200,controller.pauseRun());
        if(input.action==='resume') return json(res,200,controller.resumeRun());
        if(input.action==='cancel') return json(res,200,controller.cancelRun());
        if(input.action==='steer') return json(res,200,await controller.steerTask(String(input.taskId||''),String(input.note||'')));
        return json(res,400,{error:'Unknown action'});
      }
      return json(res,404,{error:'Not found'});
    } catch(err) {json(res,500,{error:err.message});}
  });
  return {server,async close(){if(controller){if(running)controller.cancelRun();await controller.shutdown();}server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}};
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const app=await createWebServer();
  const port=Number(process.env.AEGIS_WEB_PORT||3080);
  app.server.listen(port,'127.0.0.1',()=>console.log(`Aegis Pi Web: http://127.0.0.1:${app.server.address().port}`));
  for(const signal of ['SIGINT','SIGTERM']) process.once(signal,async()=>{await app.close();process.exit(0);});
}
