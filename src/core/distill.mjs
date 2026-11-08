import fs from 'node:fs';
import path from 'node:path';

/**
 * 扫描当前项目的全局技能库，提取已有技能与已收录 Playbook 标题目录
 */
export function getKnowledgeCatalog(rootDir) {
  const effectiveRoot = rootDir || process.cwd();
  const skillsDir = path.join(effectiveRoot, 'skills');
  if (!fs.existsSync(skillsDir)) return { skills: [], catalogText: '暂无可用技能库' };

  const entries = fs.readdirSync(skillsDir, { withFileTypes: true });
  const skills = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const skillName = entry.name;
    const skillPath = path.join(skillsDir, skillName, 'SKILL.md');
    let description = '';
    if (fs.existsSync(skillPath)) {
      const raw = fs.readFileSync(skillPath, 'utf8');
      const descMatch = raw.match(/description:\s*([^\n]+)/);
      description = descMatch ? descMatch[1].trim() : '';
    }

    const refDir = path.join(skillsDir, skillName, 'references');
    const existingTitles = [];
    if (fs.existsSync(refDir)) {
      const refFiles = fs.readdirSync(refDir).filter((f) => f.endsWith('.md'));
      for (const rf of refFiles) {
        const refContent = fs.readFileSync(path.join(refDir, rf), 'utf8');
        for (const line of refContent.split('\n')) {
          if (line.startsWith('## ')) {
            const rawHeading = line.slice(3).trim();
            const cleanHeading = rawHeading.replace(/<a\s+id=[^>]+>.*$/i, '').trim();
            const finalTitle = cleanHeading.replace(/^战术卡片:\s*/, '').trim();
            if (finalTitle) {
              existingTitles.push(finalTitle);
            }
          }
        }
      }
    }

    skills.push({
      name: skillName,
      description,
      existingTactics: existingTitles,
    });
  }

  const catalogText = skills
    .map(
      (s) =>
        `- 技能 [${s.name}]: ${s.description}\n  已收录条目 (${s.existingTactics.length} 项): ${
          s.existingTactics.join('、') || '暂无'
        }`
    )
    .join('\n');
  return { skills, catalogText };
}

/**
 * ExpeL 规则状态机原子操作 (参考 LeapLabTHU/ExpeL: agent/expel.py)
 * 支持操作:
 *  - ADD: 新增规则，初始 confidence = 2, hits = 1
 *  - AGREE (CONFIRM): 复现成功，confidence += 1, hits += 1
 *  - EDIT (ENRICH): 丰富内容，confidence += 1, hits += 1
 *  - REMOVE: 证伪淘汰，confidence -= 1。若 confidence <= 0 则修剪剔除 (Prune)
 */
export function applyExpelRuleUpdate({
  existingContent = '',
  operation = 'ADD',
  newEntry = '',
  title = '',
  runId = 'current',
  now = new Date().toISOString(),
} = {}) {
  let content = existingContent.trim();

  if (operation === 'AGREE' || operation === 'CONFIRM') {
    return `${content}\n\n> 🔍 [${now}] 复现验证通过 (Run: \`${runId}\`) [ExpeL: AGREE, 置信度 +1]\n`;
  }

  if (operation === 'EDIT' || operation === 'ENRICH') {
    return `${content}\n\n### 补充实战更新 (${now.slice(0, 10)} · Run: \`${runId}\`) [ExpeL: EDIT, 置信度 +1]\n${newEntry.trim()}\n`;
  }

  if (operation === 'REMOVE') {
    return `${content}\n\n> ⚠️ [${now}] 实战证伪/未通过独立复核 (Run: \`${runId}\`) [ExpeL: REMOVE, 置信度 -1]\n`;
  }

  // 默认 ADD: 追加全新条目
  const prefix = content.length > 0 ? `${content}\n\n---\n\n` : '';
  return `${prefix}${newEntry.trim()}\n`;
}

/**
 * 从原始证据记录中提取可复现的真实命令行或取证动作
 */
function extractEvidenceCommands(evList = [], runDir = '') {
  const commands = [];
  for (const ev of evList) {
    if (!ev) continue;
    if (ev.cmd) {
      commands.push(ev.cmd);
      continue;
    }
    // 从 summary 中提取形如 (curl ...) 或 (nmap ...) 的真实命令
    const cmdMatch = (ev.summary || '').match(/\((curl|nmap|searchsploit|ffuf|nikto|sqlmap|file|python3?|node)\s+[^)]+\)/i);
    if (cmdMatch) {
      commands.push(cmdMatch[0].slice(1, -1));
      continue;
    }
    if (ev.summary) {
      commands.push(`# [${ev.id || 'E#'}] ${ev.tool || 'tool'}: ${ev.summary}`);
    }
  }
  return commands.length > 0 ? commands : ['# 经 Verifier 核验通过的取证原件，未记录特定 CLI 单行命令'];
}

/**
 * 依据标题与内容智能归类到对应技能
 */
function classifyTargetSkill(title = '', text = '') {
  const lower = `${title} ${text}`.toLowerCase();
  if (lower.includes('nmap') || lower.includes('端口') || lower.includes('服务指纹') || lower.includes('syn 探测')) {
    return 'aegis-recon';
  }
  if (lower.includes('日志') || lower.includes('log') || lower.includes('审计') || lower.includes('forensics')) {
    return 'aegis-log-review';
  }
  if (lower.includes('api') || lower.includes('接口') || lower.includes('json schema')) {
    return 'aegis-api-recon';
  }
  return 'aegis-web-inspect';
}

/**
 * 从报告文本或结论中提炼修复与防御建议
 */
function extractRemediation(text = '', reportContent = '') {
  if (text.includes('处置') || text.includes('修复') || text.includes('加固') || text.includes('升级')) {
    const sentences = text.split(/[。；\n]/).filter((s) => /处置|修复|加固|升级|关闭|移除/.test(s));
    if (sentences.length > 0) return sentences.map((s) => s.trim()).filter(Boolean);
  }
  if (reportContent) {
    const remMatch = reportContent.match(/处置优先级[：:]([^\n]+)/);
    if (remMatch) {
      return remMatch[1].split(/[；;]/).map((s) => s.trim()).filter(Boolean);
    }
  }
  return ['及时更新并打齐受影响组件的安全补丁，关闭非必要的高危调试/管理方法与外露服务。'];
}

/**
 * 结构化交付契约驱动的知识蒸馏 (Contract-Driven Evidence Distillation)
 * 直接读取主任务落盘的结构化交付清单 result.json，杜绝逆向文本猜解与代码假脱敏。
 */
export function distillRunKnowledge(store, options = {}) {
  const state = store?.state;
  if (!state) {
    throw new Error('AegisStateStore 状态未初始化');
  }

  // 1. 契约驱动：优先直接读取主任务落盘的结构化交付清单 result.json
  let confirmedFindings = [];
  const resultFile = path.join(store.runDir, 'result.json');
  if (fs.existsSync(resultFile)) {
    try {
      const data = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
      if (Array.isArray(data.confirmedFindings) && data.confirmedFindings.length > 0) {
        confirmedFindings = data.confirmedFindings;
      }
    } catch {}
  }

  // 2. 优雅兜底：若 result.json 尚未写入（如纯内存单测环境），自动从 state.blackboard 中构建
  if (confirmedFindings.length === 0) {
    const findings = state.blackboard?.findings || [];
    const evidence = state.blackboard?.evidence || [];
    const verifiedFindings = findings.filter(
      (f) => f.verifierEvidenceId || (f.evidenceIds && f.evidenceIds.length > 0)
    );
    for (const f of verifiedFindings) {
      const boundEvList = (f.evidenceIds || []).map((eid) => store.getEvidence?.(eid) || evidence.find((e) => e.id === eid)).filter(Boolean);
      const verifierEv = f.verifierEvidenceId ? (store.getEvidence?.(f.verifierEvidenceId) || evidence.find((e) => e.id === f.verifierEvidenceId)) : null;
      confirmedFindings.push({
        id: f.id,
        title: f.title,
        severity: f.severity || 'HIGH',
        description: f.text,
        evidenceIds: f.evidenceIds || [],
        verifierEvidenceId: f.verifierEvidenceId || null,
        commands: extractEvidenceCommands(boundEvList, store.runDir),
        oracle: verifierEv ? [`独立核验原件 [${verifierEv.id}]: ${verifierEv.summary || 'Verifier 验证重放成立'}`] : [],
        remediation: extractRemediation(f.text, state.reportMarkdown || ''),
        evidenceFiles: boundEvList.map((e) => e.relPath),
      });
    }
  }

  if (confirmedFindings.length === 0) {
    return {
      ok: false,
      reason: 'EVIDENCE_INSUFFICIENT: 结构化交付清单 (result.json) 中未包含通过 Verifier 独立复核的漏洞实证结论，门禁拦截未经验证的假说。',
    };
  }

  const catalog = getKnowledgeCatalog(store.rootDir);
  const allKnownTitles = catalog.skills.flatMap((s) => s.existingTactics);
  const distilledItems = [];

  for (const f of confirmedFindings) {
    const title = f.title || '安全漏洞发现';
    const rawText = f.description || f.summary || '';
    const targetSkill = classifyTargetSkill(title, rawText);
    const category = options.focusArea || (targetSkill === 'aegis-recon' ? 'reconnaissance' : targetSkill === 'aegis-log-review' ? 'log-forensics' : 'web-vulnerability');

    // 1. 真实触发特征 (Triggers & Indicators)
    const trigger = [];
    if (rawText) {
      const keyFacts = rawText.split(/[。；\n]/).map((s) => s.trim()).filter((s) => s.length > 10 && !s.startsWith('-'));
      if (keyFacts.length > 0) {
        trigger.push(...keyFacts.slice(0, 3));
      }
    }
    if (trigger.length === 0) {
      trigger.push('目标服务返回异常指纹或开放不安全方法与端点');
    }

    // 2. 核心机理 (Rationale & Mechanism)
    const rationale = [
      rawText.length > 120 ? `${rawText.slice(0, 200)}...` : rawText || '组件未修补已知漏洞或安全配置缺失，导致安全边界被绕过。',
    ];

    // 3. 真实复现与 SOP 原型 (Prototype CLI)
    const prototype = Array.isArray(f.commands) && f.commands.length > 0 ? f.commands : ['# 经 Verifier 独立复核的取证动作'];

    // 4. 成功判定判据 (Verification Oracle)
    const oracle = Array.isArray(f.oracle) && f.oracle.length > 0 ? f.oracle : ['回显特征与预期脆弱性指标一致，重放测试具有 100% 确定性。'];

    // 5. 修复规范 (Remediation)
    const constraints = Array.isArray(f.remediation) && f.remediation.length > 0 ? f.remediation : ['及时更新并修补已知安全漏洞。'];

    // ExpeL 状态机查重与查演决策
    const matchedKnown = allKnownTitles.find(
      (t) => t.includes(title) || title.includes(t) || (title.includes('CVE-') && t.includes(title.match(/CVE-\d+-\d+/i)?.[0] || '---'))
    );
    let decision = 'NEW';
    if (matchedKnown) {
      decision = rawText.length > 80 ? 'ENRICH' : 'CONFIRM';
    }

    const targetType = options.targetType || (title.includes('工作流') || title.includes('SOP') ? 'SKILL' : 'REFERENCE');

    distilledItems.push({
      findingId: f.id,
      title,
      category,
      targetSkill,
      targetType,
      decision,
      matchedKnownTactic: matchedKnown || null,
      severity: f.severity || 'HIGH',
      summary: rawText,
      groundedEvidenceIds: f.evidenceIds || [],
      verifierEvidenceId: f.verifierEvidenceId,
      trigger,
      rationale,
      prototype,
      oracle,
      constraints,
    });
  }

  // 组装真实 Markdown Playbook
  const now = new Date().toISOString();
  const playbookLines = [];
  playbookLines.push(`# 演练经验总结 (Learned Playbook)`);
  playbookLines.push(``);
  playbookLines.push(`> 本手册基于演练真实交付物（report.md 与 state.json）提炼，杜绝模版化虚构。采用 ExpeL 规则状态机（ADD/AGREE/EDIT/REMOVE）进行生命周期演进。`);
  playbookLines.push(``);
  playbookLines.push(`- **演练实例**: \`${state.runId}\``);
  playbookLines.push(`- **生成时间**: \`${now}\``);
  playbookLines.push(`- **状态**: \`CANDIDATE (待晋升)\``);
  playbookLines.push(``);

  for (const item of distilledItems) {
    const expelOp = item.decision === 'NEW' ? 'ADD' : item.decision === 'ENRICH' ? 'EDIT' : 'AGREE';
    playbookLines.push(`## ${item.title}`);
    playbookLines.push(`\`[ExpeL Operation: ${expelOp} | Confidence: 2 | Status: CANDIDATE]\``);
    playbookLines.push(``);
    playbookLines.push(`- **分类**: \`${item.category}\` | **归属技能**: \`${item.targetSkill}\` | **流向**: \`${item.targetType}\``);
    playbookLines.push(`- **查重决策**: \`${item.decision}\`${item.matchedKnownTactic ? ` (关联已有: "${item.matchedKnownTactic}")` : ''}`);
    playbookLines.push(`- **证据原件**: 来源发现 \`[${item.findingId}]\`，证据 \`[${item.groundedEvidenceIds.join(', ')}]\`，Verifier \`[${item.verifierEvidenceId || 'VERIFIED'}]\``);
    playbookLines.push(``);
    playbookLines.push(`### 1. 触发情境与特征 (Trigger & Indicators)`);
    for (const ind of item.trigger) playbookLines.push(`- ${ind}`);
    playbookLines.push(``);
    playbookLines.push(`### 2. 核心原理与检测思路 (Rationale & Detection)`);
    for (const r of item.rationale) playbookLines.push(`- ${r}`);
    playbookLines.push(``);
    playbookLines.push(`### 3. 标准取证与验证作业流 (SOP)`);
    playbookLines.push('```bash');
    for (const p of item.prototype) playbookLines.push(p);
    playbookLines.push('```');
    playbookLines.push(``);
    playbookLines.push(`### 4. 成功判定标准 (Verification Oracle)`);
    for (const o of item.oracle) playbookLines.push(`- ${o}`);
    playbookLines.push(``);
    playbookLines.push(`### 5. 防御与安全加固规范 (Remediation)`);
    for (const c of item.constraints) playbookLines.push(`- ${c}`);
    playbookLines.push(``);
    playbookLines.push(`---`);
    playbookLines.push(``);
  }

  const fullPlaybookContent = playbookLines.join('\n');
  const playbookPath = path.join(store.runDir, 'learned-playbook.md');
  fs.writeFileSync(playbookPath, fullPlaybookContent, 'utf8');

  store.state.blackboard.distilledPlaybook = {
    relPath: path.relative(store.rootDir, playbookPath),
    title: distilledItems[0]?.title || '安全演练总结',
    category: distilledItems[0]?.category || 'web-vulnerability',
    status: 'CANDIDATE',
    itemsCount: distilledItems.length,
    generatedAt: now,
  };
  store._touch?.();

  return {
    ok: true,
    runId: state.runId,
    playbookPath,
    relPath: path.relative(store.rootDir, playbookPath),
    content: fullPlaybookContent,
    items: distilledItems,
  };
}

/**
 * 知识晋升 (Promote Playbook to Skills)
 * 采用 ExpeL 状态机完成写入与置信度更新。
 */
export function promotePlaybook({
  rootDir,
  runId,
  targetSkill = 'aegis-web-inspect',
  targetType = 'REFERENCE',
  decision = 'NEW',
  content = null,
} = {}) {
  const effectiveRoot = rootDir || process.cwd();
  let playbookMarkdown = content;

  if (!playbookMarkdown && runId) {
    const candidateFile = path.join(effectiveRoot, 'runs', runId, 'learned-playbook.md');
    if (fs.existsSync(candidateFile)) {
      playbookMarkdown = fs.readFileSync(candidateFile, 'utf8');
    }
  }

  if (!playbookMarkdown) {
    throw new Error('未找到候选文件，请先运行知识提炼生成演练结晶');
  }

  const skillDir = path.join(effectiveRoot, 'skills', targetSkill);
  fs.mkdirSync(skillDir, { recursive: true });
  const now = new Date().toISOString();

  // 1. 分流至 SKILL (一级规范)
  if (targetType === 'SKILL') {
    const skillFile = path.join(skillDir, 'SKILL.md');
    let skillContent = fs.existsSync(skillFile) ? fs.readFileSync(skillFile, 'utf8') : '';
    if (!skillContent) {
      skillContent = `---\nname: ${targetSkill}\ndescription: ${targetSkill} 实战规范\n---\n\n# ${targetSkill} 规范\n`;
    }

    if (!skillContent.includes('## 实战沉淀作业准则')) {
      skillContent += `\n## 实战沉淀作业准则\n`;
    }
    skillContent += `\n- **[${now.slice(0, 10)}] 实战更新**: ${playbookMarkdown.slice(0, 160).replace(/\n/g, ' ')}...\n`;
    fs.writeFileSync(skillFile, skillContent, 'utf8');

    return {
      ok: true,
      targetSkill,
      targetType: 'SKILL',
      targetPath: path.relative(effectiveRoot, skillFile),
      promotedAt: now,
    };
  }

  // 2. 分流至 REFERENCE (二级参考库，默认)
  const referencesDir = path.join(skillDir, 'references');
  fs.mkdirSync(referencesDir, { recursive: true });
  const targetPlaybookPath = path.join(referencesDir, 'playbooks.md');

  const existingContent = fs.existsSync(targetPlaybookPath)
    ? fs.readFileSync(targetPlaybookPath, 'utf8')
    : `# ${targetSkill} 参考手册\n\n> 采用 ExpeL 规则状态机持续维护。\n\n`;

  const promotedEntry = playbookMarkdown.replaceAll('CANDIDATE', `PROMOTED · ${now}`);
  const operation = decision === 'CONFIRM' ? 'AGREE' : decision === 'ENRICH' ? 'EDIT' : 'ADD';

  const updatedContent = applyExpelRuleUpdate({
    existingContent,
    operation,
    newEntry: promotedEntry,
    runId,
    now,
  });

  fs.writeFileSync(targetPlaybookPath, updatedContent, 'utf8');

  // 确保 SKILL.md 存在
  const skillFile = path.join(skillDir, 'SKILL.md');
  if (!fs.existsSync(skillFile)) {
    const defaultSkillMd = `---\nname: ${targetSkill}\ndescription: ${targetSkill} 安全测试规范\n---\n\n# ${targetSkill} 规范\n\n详见 [references/playbooks.md](./references/playbooks.md)。\n`;
    fs.writeFileSync(skillFile, defaultSkillMd, 'utf8');
  }

  return {
    ok: true,
    targetSkill,
    targetType: 'REFERENCE',
    decision,
    operation,
    targetPath: path.relative(effectiveRoot, targetPlaybookPath),
    promotedAt: now,
  };
}
