import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { sanitizeText, distillRunKnowledge, promotePlaybook, getKnowledgeCatalog } from '../src/core/distill.mjs';
import { AegisStateStore } from '../src/state/store.mjs';

test('Gate 2 (De-targetization): sanitizeText scrubs targets, IPs, ports, IDs, and secrets', () => {
  const scope = { targetUrl: 'http://192.168.98.129:18080' };
  const raw = '目标 http://192.168.98.129:18080/api/orders/2001 发生越权，攻击源 192.0.2.10，认证头 Bearer eyJhbGciOiJIUzI1NiJ9，password=admin123，获得 flag{sec_test_123}';
  const clean = sanitizeText(raw, scope);

  // 验证敏感靶机信息全部被替换为通用占位符
  assert.ok(!clean.includes('192.168.98.129'), 'IP 地址必须被脱敏');
  assert.ok(!clean.includes('18080'), '非标准端口必须被脱敏');
  assert.ok(!clean.includes('2001'), '资源自增数字 ID 必须被脱敏');
  assert.ok(!clean.includes('eyJhbGciOiJIUzI1NiJ9'), 'Token 必须被脱敏');
  assert.ok(!clean.includes('admin123'), '密码必须被脱敏');
  assert.ok(!clean.includes('sec_test_123'), 'Flag 必须被脱敏');

  // 验证通用占位符存在
  assert.ok(clean.includes('<TARGET_HOST>') || clean.includes('<TARGET_IP>'), '应包含靶机占位符');
  assert.ok(clean.includes('/api/orders/<ID>'), '路径应包含抽象资源标识符');
  assert.ok(clean.includes('<REDACTED_TOKEN>'), '应包含 Token 占位符');
  assert.ok(clean.includes('<REDACTED>'), '应包含凭据占位符');
  assert.ok(clean.includes('<REDACTED_FLAG>'), '应包含 Flag 占位符');
});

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

test('Gate 3 & 4 (Lifecycle): distills verified findings into candidate playbook and promotes to skills', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-distill-test-'));
  try {
    const store = new AegisStateStore({ rootDir: tmpRoot });
    store.setScope({ targetUrl: 'http://127.0.0.1:18080', authorized: true });

    // 1. 模拟工具产出证据 E1
    const ev1 = store.recordToolEvidence({
      role: 'discovery-worker',
      taskId: 'T1',
      tool: 'aegis_http_inspect',
      kind: 'http-observation',
      summary: 'GET /api/orders/2001 -> HTTP 200 (返回私有订单)',
      rawContent: '{"orderId": 2001, "owner": "alice"}',
    });

    // 2. 模拟 Verifier 独立复核 E2
    const ev2 = store.recordToolEvidence({
      role: 'verifier',
      taskId: 'T1',
      tool: 'aegis_verify_claim',
      kind: 'independent-recheck',
      summary: 'Verifier 独立重放确认 /api/orders/2001 存在越权',
      rawContent: 'Replay: HTTP 200 OK',
      metadata: { accepted: true },
    });

    // 3. 创建并更新任务为已核验
    store.upsertTask({ id: 'T1', title: '探测接口越权', role: 'discovery-worker' });
    store.updateTask('T1', { status: 'VERIFIED' });

    // 4. 晋升为已证实漏洞 F1
    store.addFinding({
      role: 'verifier',
      taskId: 'T1',
      title: '订单查询接口 /api/orders/2001 存在垂直越权访问漏洞 (IDOR)',
      severity: 'HIGH',
      text: '经探测 [E1] 与独立复核 [E2] 确认接口在未携带 Authorization 时返回私有订单',
      evidenceIds: [ev1.id],
      verifierEvidenceId: ev2.id,
    });

    // 5. 触发知识蒸馏
    const distillResult = distillRunKnowledge(store, { focusArea: 'web-api-security' });
    assert.strictEqual(distillResult.ok, true, '实证充分时蒸馏成功');
    assert.ok(fs.existsSync(distillResult.playbookPath), '候选 Playbook 必须落盘');

    const content = fs.readFileSync(distillResult.playbookPath, 'utf8');
    assert.ok(content.includes('CANDIDATE'), '初始状态应为 CANDIDATE');
    assert.ok(content.includes('/api/orders/<ID>'), '战术描述必须完成去靶机脱敏');
    assert.ok(content.includes('标准取证与验证作业流 (SOP)'), '应包含结构化 SOP');
    assert.ok(content.includes('防御与安全加固规范 (Remediation)'), '应包含修复建议');
    assert.ok(content.includes('[F1]'), '必须引用来源发现编号');

    // 6. 验证知识晋升 (Promote to Skills)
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
    assert.ok(promotedContent.includes('/api/orders/<ID>'), '技能库中的战术必须是通用规范');

    const skillDocPath = path.join(tmpRoot, 'skills', 'aegis-web-inspect', 'SKILL.md');
    assert.ok(fs.existsSync(skillDocPath), 'SKILL.md 技能说明文件必须自动就绪');

    // 7. 验证查重对比与分流 (Deduplication & Triage)
    const catalog = getKnowledgeCatalog(tmpRoot);
    assert.strictEqual(catalog.skills.length, 1, '应能检索到刚才晋升的技能');
    assert.ok(catalog.skills[0].existingTactics.length > 0, '应成功提取已有战术标题');

    // 再次在同一知识库下蒸馏相同 IDOR 漏洞，验证查重命中 (decision !== NEW)
    const secondDistill = distillRunKnowledge(store);
    assert.strictEqual(secondDistill.ok, true);
    assert.ok(
      ['CONFIRM', 'ENRICH'].includes(secondDistill.items[0].decision),
      '对于已有同类漏洞应判为 CONFIRM 或 ENRICH，避免无脑冗余追加'
    );

    // 验证分流至 SKILL (行为规范) 的写入
    const skillPromote = promotePlaybook({
      rootDir: tmpRoot,
      runId: store.runId,
      targetSkill: 'aegis-web-inspect',
      targetType: 'SKILL',
    });
    assert.strictEqual(skillPromote.targetType, 'SKILL');
    const updatedSkillDoc = fs.readFileSync(skillDocPath, 'utf8');
    assert.ok(updatedSkillDoc.includes('## 实战沉淀作业准则'), 'SKILL.md 应包含提炼的行为准则');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
