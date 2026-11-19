/**
 * @aegis/dsh-plugin-console (Host Half)
 *
 * 在 DeepSeek Harness 的内置 WebServer 上挂载 /aegis-api 接口，
 * 为网页端 Aegis 安全协同控制台提供实时状态、证据原件读取、白名单策略调整与一键演练能力。
 */

import fs from 'node:fs';
import path from 'node:path';
import { AegisStateStore } from '../../src/state/store.mjs';

async function readJsonBody(req) {
  let body = '';
  for await (const chunk of req) body += chunk;
  return body ? JSON.parse(body) : {};
}

function sendJson(res, data, statusCode = 200) {
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
  });
  res.end(JSON.stringify(data));
}

export const name = 'aegis-console-host';
export const inject = ['webServer'];

function listRecentRuns(rootDir) {
  const runsDir = path.join(rootDir, 'runs');
  if (!fs.existsSync(runsDir)) return [];
  return fs
    .readdirSync(runsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(runsDir, d.name, 'graph.db')))
    .map((d) => d.name)
    .sort()
    .reverse()
    .slice(0, 15);
}

export function apply(ctx) {
  const runtime = (globalThis.__AEGIS_RUNTIME__ ??= {});
  const readonlyCache = new Map(); // runDir -> AegisStateStore (纯只读历史实例缓存)

  const getReadonlyStore = (runDir) => {
    const resolved = path.resolve(runDir);
    if (readonlyCache.has(resolved)) return readonlyCache.get(resolved);
    if (readonlyCache.size >= 16) {
      const oldestKey = readonlyCache.keys().next().value;
      try { readonlyCache.get(oldestKey)?.graphDB?.close?.(); } catch {}
      readonlyCache.delete(oldestKey);
    }
    const store = AegisStateStore.loadFromRunDir(resolved, { readonly: true });
    readonlyCache.set(resolved, store);
    return store;
  };

  /**
   * 无状态解析目标 Store（严禁修改全局 runtime.store）：
   * 1. 指定 runId：优先返回活跃会话 store，其次只读加载 runs/<runId>
   * 2. 指定 sessionId：通过 sessionToRoot 映射 Root 后查 runsBySession 或 session.link，未绑定返回 null
   * 3. 均未指定（旧调用兼容）：兜底 runtime.store
   */
  const resolveStore = ({ runId = '', sessionId = '' } = {}) => {
    const cleanRunId = String(runId || '').trim();
    const cleanSid = String(sessionId || '').trim();

    if (cleanRunId) {
      if (!/^[A-Za-z0-9_-]+$/.test(cleanRunId)) return null;
      if (runtime.runsBySession) {
        for (const s of runtime.runsBySession.values()) {
          if (s?.runId === cleanRunId) return s;
        }
      }
      if (runtime.store?.runId === cleanRunId) return runtime.store;
      if (runtime.rootDir) {
        const targetRunDir = path.join(runtime.rootDir, 'runs', cleanRunId);
        if (fs.existsSync(path.join(targetRunDir, 'graph.db'))) {
          return getReadonlyStore(targetRunDir);
        }
      }
      return null;
    }

    if (cleanSid) {
      const rootSid = runtime.sessionToRoot?.get(cleanSid) || cleanSid;
      if (runtime.runsBySession?.has(rootSid)) {
        return runtime.runsBySession.get(rootSid);
      }
      if (runtime.rootDir) {
        const found = AegisStateStore.findBySessionId(runtime.rootDir, rootSid);
        if (found) {
          // 若命中活跃 runsBySession 中的同一 runId 则复用，否则只读缓存
          if (runtime.runsBySession) {
            for (const s of runtime.runsBySession.values()) {
              if (s?.runId === found.runId) return s;
            }
          }
          return found;
        }
      }
      return null;
    }

    return runtime.store || null;
  };

  runtime.resolveStore = resolveStore;

  ctx.webServer.register({
    kind: 'prefix',
    path: '/aegis-api',
    handler: async (req, res) => {
      try {
        const parsedUrl = new URL(req.url ?? '/aegis-api/state', 'http://127.0.0.1');
        const subPath = parsedUrl.pathname.replace(/^\/aegis-api/, '') || '/state';
        const runId = parsedUrl.searchParams.get('runId') || '';
        const sessionId = parsedUrl.searchParams.get('sessionId') || '';

        if (req.method === 'GET' && subPath === '/state') {
          const store = resolveStore({ runId, sessionId });
          return sendJson(res, {
            ok: true,
            state: store ? store.state : null,
            recentRuns: runtime.rootDir ? listRecentRuns(runtime.rootDir) : [],
          });
        }

        if (req.method === 'GET' && subPath === '/evidence') {
          const id = parsedUrl.searchParams.get('id') || '';
          const store = resolveStore({ runId, sessionId });
          if (!store) return sendJson(res, { ok: false, message: '当前会话尚未关联演练实例' }, 404);

          if (id === 'REPORT') {
            const reportPath = path.join(store.runDir, 'report.md');
            const content = fs.existsSync(reportPath)
              ? fs.readFileSync(reportPath, 'utf8')
              : '尚未生成终审报告，请点击“一键启动演练”或“生成报告”按钮。';
            return sendJson(res, { ok: true, id: 'REPORT', filePath: 'report.md', content });
          }

          if (id === 'PLAYBOOK') {
            const playbookPath = path.join(store.runDir, 'learned-playbook.md');
            if (!fs.existsSync(playbookPath)) {
              try {
                if (runtime.actions?.distillKnowledge) {
                  const dist = await runtime.actions.distillKnowledge({ store, runId: store.runId });
                  if (dist && !dist.ok) {
                    return sendJson(res, {
                      ok: true,
                      id: 'PLAYBOOK',
                      filePath: 'learned-playbook.md',
                      status: 'EMPTY',
                      content: `> 💡 尚未生成知识结晶：${dist.reason || '缺少通过 Verifier 独立复核的漏洞发现 (F#) 或磁盘原件 (E#)'}。\n\n根据四大门禁规则，Aegis 严格拒绝未经实证支撑的假说或模型幻觉沉淀为战术。`,
                    });
                  }
                }
              } catch {}
            }
            const exists = fs.existsSync(playbookPath);
            const content = exists
              ? fs.readFileSync(playbookPath, 'utf8')
              : '> 尚未生成演练知识结晶。请在演练完成或验证漏洞后生成。';
            return sendJson(res, {
              ok: true,
              id: 'PLAYBOOK',
              filePath: 'learned-playbook.md',
              status: exists ? 'READY' : 'EMPTY',
              content,
            });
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

          if (action === 'distill_knowledge') {
            const store = resolveStore({ runId: body.runId, sessionId: body.sessionId });
            const result = await actions.distillKnowledge({ ...body, store });
            return sendJson(res, result);
          }
          if (action === 'promote_knowledge') {
            const store = resolveStore({ runId: body.runId, sessionId: body.sessionId });
            const result = await actions.promoteKnowledge({ ...body, store, runId: body.runId || store?.runId });
            return sendJson(res, result);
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

