import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { distillRunKnowledge, promotePlaybook, getKnowledgeCatalog, applyExpelRuleUpdate } from '../src/core/distill.mjs';
import { AegisStateStore } from '../src/state/store.mjs';

test('Gate 1 (Evidence Grounding): rejects unverified findings and hallucinated hypotheses', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-distill-test-'));
  try {
    const store = new AegisStateStore({ rootDir: tmpRoot });
    // 仅添加未经验证的假说 H1，无已核验的 F# 或 E#
    store.addHypothesis({
      role: 'discovery-worker',
      taskId: 'T1',
      text: '可能存在 SQL 注入漏洞',
      confidence: '低',
    });

    const res = distillRunKnowledge(store);
    assert.strictEqual(res.ok, false, '无实证支撑时必须拒绝沉淀知识');
    assert.ok(res.reason.includes('EVIDENCE_INSUFFICIENT'), '应返回实证不足门禁原因');

    const candidateFile = path.join(store.runDir, 'learned-playbook.md');
    assert.strictEqual(fs.existsSync(candidateFile), false, '被拒绝时不应生成任何 Playbook 文件');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Gate 2 & 3 (Authentic Distillation): extracts real commands, triggers, and oracles directly from report and state', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-distill-test-'));
  try {
    const store = new AegisStateStore({ rootDir: tmpRoot });
    store.setScope({ targetUrl: 'http://192.168.98.130', authorized: true });

    // 1. 模拟 Worker 真实产出的 E1 取证日志（记录真实 curl 命令）
    const ev1 = store.recordToolEvidence({
      role: 'web-worker',
      taskId: 'T3',
      tool: 'curl',
      kind: 'http-observation',
      summary: 'PHP CGI 参数注入（CVE-2012-1823）指纹探测：-s 泄露源码 (curl -sS -m 20 -i "http://192.168.98.130/index.php?-s")',
      rawContent: 'HTTP/1.1 200 OK\r\nX-Powered-By: PHP/5.2.4\r\n\r\n<code><span style="color: #000000">&lt;?php ...',
    });

    // 2. 模拟 Verifier 独立复核 E2
    const ev2 = store.recordToolEvidence({
      role: 'verifier',
      taskId: 'T3',
      tool: 'aegis_verify_claim',
      kind: 'independent-recheck',
      summary: 'Verifier 独立重放确认 /index.php?-s 存在语法高亮源码泄露',
      rawContent: 'Replay status=200 size=2459 bytes match',
      metadata: { accepted: true },
    });

    store.upsertTask({ id: 'T3', title: '验证 PHP-CGI 参数注入', role: 'web-worker' });
    store.updateTask('T3', { status: 'VERIFIED' });

    // 3. 真实漏洞结论 F1（包含真实 CVE、参数、机理）
    store.addFinding({
      role: 'verifier',
      taskId: 'T3',
      title: 'CVE-2012-1823：PHP-CGI 查询字符串参数注入 RCE',
      severity: 'HIGH',
      text: '确认目标存在 CVE-2012-1823。请求 /index.php?-s 返回 HTTP 200 且响应体为 index.php 的 syntax-highlighted 源码。根因：PHP 5.2.4 未打补丁配合 Apache CGI 模式。',
      evidenceIds: [ev1.id],
      verifierEvidenceId: ev2.id,
    });

    // 4. 触发真实蒸馏
    const res = distillRunKnowledge(store, { focusArea: 'web-vulnerability' });
    assert.strictEqual(res.ok, true, '实证充分时必须蒸馏成功');
    assert.ok(fs.existsSync(res.playbookPath), '候选 Playbook 必须落盘');

    const content = fs.readFileSync(res.playbookPath, 'utf8');

    // 验证：完全保留真实知识，绝不出现假模版和破坏性抹除
    assert.ok(content.includes('CVE-2012-1823'), '必须保留真实漏洞 CVE 编号');
    assert.ok(content.includes('curl -sS -m 20 -i "http://192.168.98.130/index.php?-s"'), '必须保留真实执行并验证成立的取证命令行');
    assert.ok(!content.includes('/api/orders/<ID>'), '绝对禁止套用订单越权假模版');
    assert.ok(content.includes('syntax-highlighted') || content.includes('源码'), '成功判定判据中应提取出真实复现特征');
    assert.ok(content.includes('CANDIDATE'), '初始状态应为 CANDIDATE');
    assert.strictEqual(res.items[0].targetSkill, 'aegis-web-inspect', 'Web RCE 应归入 aegis-web-inspect');

    // 5. 验证知识晋升 (Promote to Skills)
    const promoteResult = promotePlaybook({
      rootDir: tmpRoot,
      runId: store.runId,
      targetSkill: 'aegis-web-inspect',
    });
    assert.strictEqual(promoteResult.ok, true, '晋升成功');

    const skillRefPath = path.join(tmpRoot, 'skills', 'aegis-web-inspect', 'references', 'playbooks.md');
    assert.ok(fs.existsSync(skillRefPath), '全局 playbooks.md 必须存在');

    const promotedContent = fs.readFileSync(skillRefPath, 'utf8');
    assert.ok(promotedContent.includes('PROMOTED'), '入库后状态应变更为 PROMOTED');
    assert.ok(promotedContent.includes('CVE-2012-1823'), '晋升入库的必须是真实战术手册');

    // 6. 验证 ExpeL 规则状态机演进（查重与 AGREE/EDIT 判定）
    const catalog = getKnowledgeCatalog(tmpRoot);
    assert.strictEqual(catalog.skills.length, 1, '应能检索到刚才晋升的技能');
    assert.ok(catalog.skills[0].existingTactics.length > 0, '应成功提取已有战术标题');

    // 再次在同一知识库下蒸馏相同漏洞，决策应为 CONFIRM 或 ENRICH
    const secondDistill = distillRunKnowledge(store);
    assert.strictEqual(secondDistill.ok, true);
    assert.ok(
      ['CONFIRM', 'ENRICH'].includes(secondDistill.items[0].decision),
      '对于已有实战战术应判为 CONFIRM 或 ENRICH'
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
