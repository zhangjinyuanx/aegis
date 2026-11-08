import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { apply, name } from '../plugins/aegis-distill/index.mjs';
import { AegisStateStore } from '../src/state/store.mjs';

test('Aegis Distill Plugin: registers tool and automatically triggers on store completion', async () => {
  assert.strictEqual(name, 'aegis-distill');

  const registeredTools = [];
  const eventHandlers = new Map();

  const mockCtx = {
    tools: {
      register: (tool) => {
        registeredTools.push(tool);
      },
    },
    on: (evt, fn) => {
      eventHandlers.set(evt, fn);
    },
    inject: (deps, fn) => {
      // simulate no webServer or mock
    },
  };

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-plugin-distill-test-'));
  try {
    const store = new AegisStateStore({ rootDir: tmpRoot });
    store.setScope({ targetUrl: 'http://192.168.98.130', authorized: true });

    // 初始化全局 runtime
    const runtime = (globalThis.__AEGIS_RUNTIME__ = { store });

    // 激活插件
    apply(mockCtx);

    // 验证工具注册
    const distillTool = registeredTools.find((t) => t.name === 'aegis_distill_knowledge');
    assert.ok(distillTool, '插件必须成功注册 aegis_distill_knowledge 工具');

    // 模拟存入 Worker 真实证据与 Verifier 独立复核
    const ev1 = store.recordToolEvidence({
      role: 'web-worker',
      taskId: 'T1',
      tool: 'curl',
      kind: 'http-observation',
      summary: 'WebDAV 目录内容探测 (curl -sS -m 20 -i -X PROPFIND -H "Depth: 1" http://192.168.98.130/dav/)',
      rawContent: 'HTTP/1.1 207 Multi-Status\r\nDAV: 1, 2\r\n\r\n<D:multistatus xmlns:D="DAV:">',
    });

    const ev2 = store.recordToolEvidence({
      role: 'verifier',
      taskId: 'T1',
      tool: 'aegis_verify_claim',
      kind: 'independent-recheck',
      summary: 'Verifier 独立重放确认 /dav/ 开放 PROPFIND 与写方法',
      rawContent: 'Replay: 207 Multi-Status match',
      metadata: { accepted: true },
    });

    store.upsertTask({ id: 'T1', title: 'WebDAV 暴露面探测', role: 'web-worker' });
    store.updateTask('T1', { status: 'VERIFIED' });

    store.addFinding({
      role: 'verifier',
      taskId: 'T1',
      title: 'WebDAV /dav/ 开放危险写方法与目录枚举',
      severity: 'HIGH',
      text: '目标 /dav/ 支持 OPTIONS, PUT, DELETE, MOVE, PROPFIND 等方法，属高危暴露面。',
      evidenceIds: [ev1.id],
      verifierEvidenceId: ev2.id,
    });

    // 触发任务完成信号（演练结束）
    store.setStatus('COMPLETED');

    // 等待微任务队列让事件处理函数执行
    await new Promise((resolve) => setTimeout(resolve, 50));

    // 验证候选 Playbook 已自动生成
    const candidateFile = path.join(store.runDir, 'learned-playbook.md');
    assert.ok(fs.existsSync(candidateFile), '演练结束后 learned-playbook.md 必须由插件自动触发生成');

    const content = fs.readFileSync(candidateFile, 'utf8');
    assert.ok(content.includes('WebDAV /dav/ 开放危险写方法与目录枚举'), '应提炼出真实的 WebDAV 漏洞标题');
    assert.ok(content.includes('curl -sS -m 20 -i -X PROPFIND -H "Depth: 1" http://192.168.98.130/dav/'), '应提炼出真实的 PROPFIND 命令');
    assert.ok(!content.includes('/api/orders/<ID>'), '绝不应套用假模版');

    // 验证技能库中的全局 playbooks.md 是否已被自动晋升
    const promotedSkillFile = path.join(tmpRoot, 'skills', 'aegis-web-inspect', 'references', 'playbooks.md');
    assert.ok(fs.existsSync(promotedSkillFile), '实战经验必须自动晋升至技能库');
    const promotedContent = fs.readFileSync(promotedSkillFile, 'utf8');
    assert.ok(promotedContent.includes('WebDAV /dav/ 开放危险写方法与目录枚举'), '技能库中应收录该条真实战术');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    delete globalThis.__AEGIS_RUNTIME__;
  }
});

