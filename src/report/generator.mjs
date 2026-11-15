import fs from 'node:fs';
import path from 'node:path';

/**
 * Generates structured final/interim report (report.md) and benchmark record (result.json)
 * from the Evidence Blackboard & Task Board (FR-08, M-07, NFR-01, NFR-02, NFR-03).
 */
export function generateRunReport(store, { leadSummary = '' } = {}) {
  const { state } = store;
  const { findings, observations, hypotheses, reviews, evidence, interventions } = state.blackboard;
  const m = state.metrics;

  const lines = [];
  lines.push(`# Aegis 安全分析报告 (${state.runId})`);
  lines.push('');
  lines.push(`- **运行状态**: \`${state.status}\``);
  lines.push(`- **会话轨迹**: \`transcript.jsonl\` (会话 ID: \`${state.sessionId || '无'}\`)`);
  lines.push(`- **模型配置**: \`${state.modelLabel}\``);
  lines.push(`- **授权目标**: \`${state.scope.targetUrl || '未指定'}\` | **日志路径**: \`${state.scope.logsPath || '未指定'}\``);
  lines.push(`- **累计耗时**: \`${store.formatElapsed()}\` (${store.getElapsedSeconds()}s)`);
  lines.push(`- **模型与工具统计**: 模型调用 ${m.modelCalls} 次 (In: ${m.tokensIn} / Out: ${m.tokensOut} / Cache: ${m.cacheReadTokens}, 约 $${m.costUsd.toFixed(4)}) | 工具取证 ${m.toolCalls} 次 | 人工介入 ${m.humanInterventions} 次`);
  lines.push('');

  if (leadSummary && leadSummary.trim()) {
    lines.push('## 0. Lead 综合研判摘要');
    lines.push('');
    lines.push(leadSummary.trim());
    lines.push('');
  }

  lines.push('## 一、已证实的漏洞结论 (Confirmed Findings — 已通过 Verifier 独立复核)');
  lines.push('');
  if (findings.length === 0) {
    lines.push('- *(暂无已通过双重证据复核的漏洞结论)*');
  } else {
    for (const f of findings) {
      lines.push(`### [${f.id}] [${f.severity}] ${f.title}`);
      lines.push(`- **结论描述**: ${f.text}`);
      const evLinks = (f.evidenceIds || []).map(eid => {
        const ev = store.getEvidence(eid);
        return ev ? `\`${eid}\` (\`${ev.relPath}\`)` : `\`${eid}\``;
      });
      lines.push(`- **绑定证据**: ${evLinks.join(' + ') || '无'}`);
      lines.push('');
    }
  }
  lines.push('');

  lines.push('## 二、客观观察与攻击时间线 (Observations & Timeline — 已核对原始日志)');
  lines.push('');
  if (observations.length === 0) {
    lines.push('- *(暂无已登记的客观观察)*');
  } else {
    for (const o of observations) {
      const evTags = (o.evidenceIds || []).map(eid => {
        const ev = store.getEvidence(eid);
        return ev ? `\`${eid}\` (\`${ev.relPath}\`)` : `\`${eid}\``;
      }).join(', ');
      lines.push(`- **[${o.id}] (${o.role})**: ${o.text} — 证据: ${evTags}`);
    }
  }
  lines.push('');

  lines.push('## 三、待验证的假设 (Unverified Hypotheses — 严禁与已确认结论混淆)');
  lines.push('');
  if (hypotheses.length === 0) {
    lines.push('- *(暂无待验证假设)*');
  } else {
    for (const h of hypotheses) {
      lines.push(`- **[${h.id}] [状态: ${h.status} | 置信度: ${h.confidence}]**: ${h.text}${h.targetTaskId ? ` (关联任务: \`${h.targetTaskId}\`)` : ''}`);
    }
  }
  lines.push('');

  lines.push('## 四、未完成/异常中止与审查拦截记录 (Unresolved / Rejected)');
  lines.push('');
  const rejectedReviews = reviews.filter(r => r.verdict === 'REJECT' || r.verdict === 'WARN');
  const incompleteTasks = state.tasks.filter(t => t.status !== 'VERIFIED');

  if (rejectedReviews.length === 0 && incompleteTasks.length === 0 && interventions.length === 0) {
    lines.push('- 所有计划任务均已通过准入与准出审查，无异常拦截。');
  } else {
    for (const r of rejectedReviews) {
      lines.push(`- **[${r.id}] [${r.stage} ${r.verdict}]**: ${r.reason}`);
    }
    for (const t of incompleteTasks) {
      lines.push(`- **[任务未完成: ${t.id}] (${t.role})**: 当前状态 \`${t.status}\` — ${t.progress}`);
    }
    for (const intv of interventions) {
      lines.push(`- **[人工介入: ${intv.action}]**${intv.targetTaskId ? ` (\`${intv.targetTaskId}\`)` : ''}: ${intv.message || '执行控制指令'}`);
    }
  }
  lines.push('');

  lines.push('## 五、原始取证文件清单 (Evidence Files)');
  lines.push('');
  if (evidence.length === 0) {
    lines.push('- *(未生成取证文件)*');
  } else {
    for (const ev of evidence) {
      lines.push(`- **[${ev.id}]** \`${ev.relPath}\` (${ev.bytes} B, \`${ev.tool}\`, 任务 \`${ev.taskId || '-'}\`, 复核: ${ev.verified ? '✓ 已验证' : '待验证'}) — ${ev.summary}`);
    }
  }
  lines.push('');

  const markdown = lines.join('\n');
  store.state.reportMarkdown = markdown;

  const reportPath = path.join(store.runDir, 'report.md');
  fs.writeFileSync(reportPath, markdown, 'utf8');

  // 提取已通过门禁与 Verifier 复核的结构化漏洞实证列表（供自主学习插件等外部组件直接消费）
  const verifiedFindings = findings.filter(f => f.verifierEvidenceId || (f.evidenceIds && f.evidenceIds.length > 0));
  const confirmedFindings = verifiedFindings.map(f => {
    const boundEvList = (f.evidenceIds || []).map(eid => store.getEvidence?.(eid) || evidence.find(e => e.id === eid)).filter(Boolean);
    const verifierEv = f.verifierEvidenceId ? (store.getEvidence?.(f.verifierEvidenceId) || evidence.find(e => e.id === f.verifierEvidenceId)) : null;

    const commands = [];
    for (const ev of boundEvList) {
      if (ev.cmd) {
        commands.push(ev.cmd);
      } else {
        const m = (ev.summary || '').match(/\((curl|nmap|searchsploit|ffuf|nikto|sqlmap|file|python3?|node)\s+[^)]+\)/i);
        if (m) commands.push(m[0].slice(1, -1));
        else if (ev.summary) commands.push(`# [${ev.id}] ${ev.tool}: ${ev.summary}`);
      }
    }
    if (commands.length === 0) {
      commands.push('# 经 Verifier 独立复核的取证文件');
    }

    const oracle = [];
    if (verifierEv) {
      oracle.push(`独立核验原件 [${verifierEv.id}]: ${verifierEv.summary || 'Verifier 验证重放成立'}`);
    }
    if (f.text && (f.text.includes('返回') || f.text.includes('证实') || f.text.includes('证明'))) {
      const sentences = f.text.split(/[。；\n]/).filter(s => /返回|证实|证明|高亮|存在|命中/.test(s));
      if (sentences.length > 0) oracle.push(...sentences.slice(0, 2).map(s => s.trim()));
    }

    let remediation = [];
    if (f.text && (f.text.includes('处置') || f.text.includes('修复') || f.text.includes('升级'))) {
      const sentences = f.text.split(/[。；\n]/).filter(s => /处置|修复|加固|升级|关闭|移除/.test(s));
      if (sentences.length > 0) remediation = sentences.map(s => s.trim()).filter(Boolean);
    }
    if (remediation.length === 0 && leadSummary) {
      const remMatch = leadSummary.match(/处置优先级[：:]([^\n]+)/);
      if (remMatch) remediation = remMatch[1].split(/[；;]/).map(s => s.trim()).filter(Boolean);
    }
    if (remediation.length === 0) {
      remediation = ['及时更新并打齐受影响组件的安全补丁，关闭非必要的高危调试/管理方法与外露服务。'];
    }

    return {
      id: f.id,
      title: f.title,
      severity: f.severity || 'HIGH',
      description: f.text,
      evidenceIds: f.evidenceIds || [],
      verifierEvidenceId: f.verifierEvidenceId || null,
      commands,
      oracle,
      remediation,
      evidenceFiles: boundEvList.map(ev => ev.relPath),
    };
  });

  const resultPayload = {
    runId: state.runId,
    sessionId: state.sessionId || null,
    status: state.status,
    startedAt: state.startedAt,
    completedAt: new Date().toISOString(),
    elapsedSeconds: store.getElapsedSeconds(),
    model: state.modelLabel,
    scope: state.scope,
    metrics: state.metrics,
    confirmedFindings,
    tasks: state.tasks.map(t => ({
      id: t.id,
      title: t.title,
      role: t.role,
      dependsOn: t.dependsOn,
      status: t.status,
      admission: t.admission,
      acceptance: t.acceptance,
      outputEvidenceIds: t.outputEvidenceIds,
    })),
    counts: {
      evidence: evidence.length,
      observations: observations.length,
      hypotheses: hypotheses.length,
      findings: findings.length,
      reviews: reviews.length,
      interventions: interventions.length,
    },
    files: {
      reportMd: path.relative(store.rootDir, reportPath),
      stateJson: path.relative(store.rootDir, path.join(store.runDir, 'state.json')),
      blackboardJsonl: path.relative(store.rootDir, path.join(store.runDir, 'blackboard.jsonl')),
      transcriptJsonl: path.relative(store.rootDir, path.join(store.runDir, 'transcript.jsonl')),
      sessionLink: path.relative(store.rootDir, path.join(store.runDir, 'session.link')),
    },
  };

  const resultPath = path.join(store.runDir, 'result.json');
  fs.writeFileSync(resultPath, JSON.stringify(resultPayload, null, 2) + '\n', 'utf8');
  store._saveState();

  return { markdown, reportPath, resultPath, resultPayload };
}

