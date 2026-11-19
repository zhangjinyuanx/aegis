import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { apply as applyConsole } from '../plugins/aegis-console/index.mjs';
import { AegisStateStore } from '../src/state/store.mjs';

test('Console API: 按 sessionId 与 runId 严格隔离，不回退污染全局 runtime.store', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-console-iso-'));
  let handler = null;
  const mockCtx = {
    webServer: {
      register: (cfg) => {
        handler = cfg.handler;
      },
    },
  };

  try {
    const storeA = new AegisStateStore({ rootDir: tmpRoot });
    storeA.setSessionId('session-A');
    storeA.setScope({ targetUrl: 'http://10.0.0.1', authorized: true });

    const storeB = new AegisStateStore({ rootDir: tmpRoot });
    storeB.setSessionId('session-B');
    storeB.setScope({ targetUrl: 'http://10.0.0.2', authorized: true });

    const runtime = (globalThis.__AEGIS_RUNTIME__ = {
      rootDir: tmpRoot,
      store: storeB, // 全局最后激活的是 B
      runsBySession: new Map([
        ['session-A', storeA],
        ['session-B', storeB],
      ]),
      sessionToRoot: new Map([
        ['session-A', 'session-A'],
        ['worker-A1', 'session-A'],
        ['session-B', 'session-B'],
      ]),
    });

    applyConsole(mockCtx);
    assert.ok(handler, '应注册 /aegis-api handler');

    const callGet = async (url) => {
      let statusCode = 200;
      let raw = '';
      const req = { method: 'GET', url };
      const res = {
        writeHead: (code) => { statusCode = code; },
        end: (chunk) => { raw += chunk || ''; },
      };
      await handler(req, res);
      return { statusCode, body: JSON.parse(raw) };
    };

    // 1. session-A 精确返回 storeA，不受全局 store=storeB 影响
    const resA = await callGet('/aegis-api/state?sessionId=session-A');
    assert.strictEqual(resA.body.state?.runId, storeA.runId);
    assert.strictEqual(resA.body.state?.scope?.targetUrl, 'http://10.0.0.1');

    // 2. 工兵子会话 worker-A1 也能自动映射回团队根 runId (storeA)
    const resSub = await callGet('/aegis-api/state?sessionId=worker-A1');
    assert.strictEqual(resSub.body.state?.runId, storeA.runId);

    // 3. 空白未绑定新会话 session-empty 返回 null，绝不串台显示 storeB
    const resEmpty = await callGet('/aegis-api/state?sessionId=session-empty');
    assert.strictEqual(resEmpty.body.ok, true);
    assert.strictEqual(resEmpty.body.state, null);

    // 4. 通过 runId 只读查看历史记录，不污染全局 runtime.store
    const resRunA = await callGet(`/aegis-api/state?runId=${encodeURIComponent(storeA.runId)}`);
    assert.strictEqual(resRunA.body.state?.runId, storeA.runId);
    assert.strictEqual(runtime.store.runId, storeB.runId);

    // 5. 模拟服务重启（清空内存 runsBySession），仍能通过 session.link 找回 session-A
    runtime.runsBySession.clear();
    runtime.sessionToRoot.clear();
    runtime.store = null;
    const resRestartA = await callGet('/aegis-api/state?sessionId=session-A');
    assert.strictEqual(resRestartA.body.state?.runId, storeA.runId);
  } finally {
    delete globalThis.__AEGIS_RUNTIME__;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

