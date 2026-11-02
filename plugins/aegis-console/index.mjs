/**
 * @aegis/dsh-plugin-console (Host Half)
 *
 * 在 DeepSeek Harness 的内置 WebServer 上挂载 /aegis-api 接口，
 * 为网页端 Aegis 安全协同控制台提供实时状态、证据原件读取、白名单策略调整与一键演练能力。
 */

import fs from 'node:fs';
import path from 'node:path';
import { AegisStateStore } from '../../src/state/store.mjs';

export const name = 'aegis-console-host';
export const inject = ['webServer'];

async function readJsonBody(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 512 * 1024) throw new Error('Request body too large');
  }
  return body ? JSON.parse(body) : {};
}

function sendJson(res, data, status = 200) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

function listRecentRuns(rootDir) {
  const runsDir = path.join(rootDir, 'runs');
  if (!fs.existsSync(runsDir)) return [];
  return fs
    .readdirSync(runsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(runsDir, d.name, 'state.json')))
    .map((d) => d.name)
    .sort()
    .reverse()
    .slice(0, 15);
}

export function apply(ctx) {
  const runtime = (globalThis.__AEGIS_RUNTIME__ ??= {});

  ctx.webServer.register({
    kind: 'prefix',
    path: '/aegis-api',
    handler: async (req, res) => {
      try {
        const parsedUrl = new URL(req.url ?? '/aegis-api/state', 'http://127.0.0.1');
        const subPath = parsedUrl.pathname.replace(/^\/aegis-api/, '') || '/state';

        if (req.method === 'GET' && subPath === '/state') {
          const store = runtime.store;
          return sendJson(res, {
            ok: true,
            workflowRunning: Boolean(runtime.workflowRunning),
            state: store ? store.state : null,
            accessPolicy: runtime.accessPolicy || null,
            accessAuditLog: runtime.accessAuditLog || [],
            recentRuns: runtime.rootDir ? listRecentRuns(runtime.rootDir) : [],
          });
        }

        if (req.method === 'GET' && subPath === '/evidence') {
          const id = parsedUrl.searchParams.get('id') || '';
          const store = runtime.store;
          if (!store) return sendJson(res, { ok: false, message: 'Store not initialized' }, 404);

          if (id === 'REPORT') {
            const reportPath = path.join(store.runDir, 'report.md');
            const content = fs.existsSync(reportPath)
              ? fs.readFileSync(reportPath, 'utf8')
              : '尚未生成终审报告，请点击“一键启动演练”或“生成报告”按钮。';
            return sendJson(res, { ok: true, id: 'REPORT', filePath: 'report.md', content });
          }

          const evObj = store.readEvidenceContent(id);
          if (!evObj) {
            return sendJson(res, { ok: false, message: `未找到证据原件 ${id}` }, 404);
          }
          return sendJson(res, {
            ok: true,
            id: evObj.id,
            summary: evObj.summary,
            filePath: evObj.relPath,
            sha256: evObj.sha256,
            role: evObj.role,
            tool: evObj.tool,
            timestamp: evObj.createdAt,
            content: evObj.raw,
          });
        }

        if (req.method === 'POST' && subPath === '/action') {
          const body = await readJsonBody(req);
          const action = body.action;
          const actions = runtime.actions;

          if (!actions) {
            return sendJson(res, { ok: false, message: 'Aegis gates plugin not ready' }, 503);
          }

          if (action === 'start_workflow') {
            const result = await actions.startWorkflow(body.goal);
            return sendJson(res, result);
          }
          if (action === 'test_access_control') {
            const result = await actions.testAccessControl(body.command);
            return sendJson(res, result);
          }
          if (action === 'update_access_policy') {
            const result = await actions.updateAccessPolicy(body.policy || {});
            return sendJson(res, result);
          }
          if (action === 'inject_fault') {
            const result = await actions.injectFault(body.faultType);
            return sendJson(res, result);
          }
          if (action === 'steer_task') {
            const result = await actions.steerTask(body.taskId, body.note);
            return sendJson(res, result);
          }
          if (action === 'build_report') {
            const result = await actions.buildReport();
            return sendJson(res, result);
          }
          if (action === 'switch_run' && body.runId && runtime.rootDir) {
            const targetRunDir = path.join(runtime.rootDir, 'runs', String(body.runId));
            if (fs.existsSync(path.join(targetRunDir, 'state.json'))) {
              runtime.store = AegisStateStore.loadFromRunDir(targetRunDir);
              return sendJson(res, { ok: true, message: `已切换至历史运行记录 ${body.runId}` });
            }
            return sendJson(res, { ok: false, message: `未找到运行记录 ${body.runId}` }, 404);
          }
          if (action === 'new_run' && runtime.rootDir) {
            runtime.store = new AegisStateStore({
              rootDir: runtime.rootDir,
              modelName: 'deepseek-official/deepseek-flash (Harness)',
            });
            if (runtime.fixture) {
              runtime.store.setScope({
                targetUrl: runtime.fixture.targetUrl,
                logsPath: runtime.fixture.logsPath,
                authorized: true,
              });
            }
            return sendJson(res, { ok: true, message: `已新建运行实例 ${runtime.store.runId}` });
          }

          return sendJson(res, { ok: false, message: `未知动作: ${action}` }, 400);
        }

        return sendJson(res, { ok: false, message: 'Not Found' }, 404);
      } catch (err) {
        return sendJson(res, { ok: false, message: err.message }, 500);
      }
    },
  });
}

export default { name, inject, apply };
