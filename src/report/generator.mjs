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
        return ev ? `\`${eid}\` (\`${ev.relPath}\`, SHA-256: \`${ev.sha256.slice(0, 12)}...\`)` : `\`${eid}\``;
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

  const resultPayload = {
    runId: state.runId,
    status: state.status,
    startedAt: state.startedAt,
    completedAt: new Date().toISOString(),
    elapsedSeconds: store.getElapsedSeconds(),
    model: state.modelLabel,
    scope: state.scope,
    metrics: state.metrics,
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
    },
  };

  const resultPath = path.join(store.runDir, 'result.json');
  fs.writeFileSync(resultPath, JSON.stringify(resultPayload, null, 2) + '\n', 'utf8');
  store._saveState();

  return { markdown, reportPath, resultPath, resultPayload };
}

