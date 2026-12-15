import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { AegisStateStore } from '../src/state/store.mjs';
import { createToolHandlers } from '../plugins/aegis-orchestrator/tools/handlers.mjs';
import { isToolAllowedForRole } from '../plugins/aegis-orchestrator/roles.mjs';

test('aegis_finish_run: 存在 RUNNING 任务默认拦截；全部闭环后停表、故障隔离验 PoC 并返回汇总', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-finish-run-'));
  try {
    const store = new AegisStateStore({ rootDir: tmpRoot });
    const workDir = path.join(store.runDir, 'work');
    fs.mkdirSync(workDir, { recursive: true });

    store.graphDB.upsertTask({ id: 'T1', title: '测试任务', role: 'worker', status: 'RUNNING', deps: [] });
    store._touch();

    fs.writeFileSync(
      path.join(workDir, 'poc_01_pass.py'),
      'import sys\nprint("POS: vulnerable match | NEG: baseline safe")\nsys.exit(0)\n'
    );
    fs.writeFileSync(
      path.join(workDir, 'poc_02_fail.py'),
      'import sys\nprint("not vulnerable")\nsys.exit(1)\n'
    );
    fs.writeFileSync(
      path.join(workDir, 'poc_03_error.py'),
      'raise RuntimeError("boom")\n'
    );
    fs.writeFileSync(
      path.join(workDir, 'poc_04_timeout.py'),
      'import time\ntime.sleep(5)\n'
    );
    fs.writeFileSync(
      path.join(workDir, 'fail_poc_negative.py'),
      'raise SystemExit("should never be executed")\n'
    );

    const runtime = {
      store,
      getRunStore: () => store,
      agentRoles: new Map(),
      agentTasks: new Map(),
    };
    const handlers = createToolHandlers(runtime);

    // 1. 存在 RUNNING 任务时默认拒绝停表
    const blocked = await handlers.aegis_finish_run({ timeout: 1 }, { agent: { id: 'lead-1' } });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.runningTasks.length, 1);
    assert.equal(store.state.completedAt, null);

    // 2. 结项后正常收尾：停表 + 批量 PoC 验真 + aegis-query.py summary
    store.updateTask('T1', { status: 'VERIFIED', resultSummary: 'done' });
    const res = await handlers.aegis_finish_run({ timeout: 1 }, { agent: { id: 'lead-1' } });
    assert.equal(res.ok, true);
    assert.equal(res.reportPath, path.join(store.runDir, 'report.md'));
    assert.ok(res.timing.completedAt, '应已写入 completedAt 停表');
    assert.equal(store.state.status, 'COMPLETED');
    assert.equal(store.getElapsedSeconds(), res.timing.elapsedSeconds, '停表后耗时应定格');
    assert.match(res.taskSummary, /T1\s+\|\s+VERIFIED/, '应自动执行 aegis-query.py summary 并返回任务总览');
    assert.match(res.nextWorkflow, /final-report.*self-learning/);

    assert.equal(res.pocVerify.ok, true);
    assert.deepEqual(
      {
        total: res.pocVerify.summary.total,
        passed: res.pocVerify.summary.passed,
        failed: res.pocVerify.summary.failed,
        errored: res.pocVerify.summary.errored,
        timedOut: res.pocVerify.summary.timedOut,
      },
      { total: 4, passed: 1, failed: 1, errored: 1, timedOut: 1 }
    );
    assert.equal(res.pocVerify.summary.reproducibilityRate, 25.0);

    const byName = Object.fromEntries(res.pocVerify.results.map((r) => [r.name, r]));
    assert.equal(byName['poc_01_pass.py'].status, 'PASS');
    assert.equal(byName['poc_02_fail.py'].status, 'FAIL');
    assert.equal(byName['poc_03_error.py'].status, 'ERROR');
    assert.equal(byName['poc_04_timeout.py'].status, 'TIMEOUT');
    assert.equal(byName['fail_poc_negative.py'], undefined);

    assert.equal(fs.existsSync(res.pocVerify.jsonPath), true);
    assert.match(res.pocVerify.reportText, /TOTAL: 4 \| PASS: 1 \| FAIL: 1 \| ERROR: 1 \| TIMEOUT: 1 \| 可复现率: 25\.0% \(1\/4\)/);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('aegis_finish_run: 渗透测试无 poc_*.py 时自动跳过 PoC 验真、支持 force 收尾且仅对 Lead 放行', async () => {
  assert.equal(isToolAllowedForRole('lead', 'aegis_finish_run'), true);
  assert.equal(isToolAllowedForRole('worker', 'aegis_finish_run'), false);

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-finish-pentest-'));
  try {
    const store = new AegisStateStore({ rootDir: tmpRoot });
    store.graphDB.upsertTask({ id: 'T1', title: '长耗时任务', role: 'worker', status: 'RUNNING', deps: [] });
    store._touch();

    const runtime = {
      store,
      getRunStore: () => store,
      agentRoles: new Map(),
      agentTasks: new Map(),
    };
    const handlers = createToolHandlers(runtime);

    const res = await handlers.aegis_finish_run({ force: true }, { agent: { id: 'lead-1' } });
    assert.equal(res.ok, true);
    assert.equal(res.pocVerify, null, '无 work/poc_*.py 时应跳过 PoC 批量验证');
    assert.ok(res.timing.completedAt);
    assert.equal(typeof res.timing.elapsedMinutes, 'number');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
