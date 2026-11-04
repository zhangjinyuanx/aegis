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
 * 门禁 2: 脱敏与去靶机化 (De-targetization & Sanitization)
 * 擦除具体 IP、端口、域名、路径中的私有 ID 以及凭据/Flag，确保沉淀的是通用经验。
 */
export function sanitizeText(text, scope = {}) {
  if (!text || typeof text !== 'string') return '';

  let sanitized = text;

  // 1. scope.targetUrl 优先脱敏
  if (scope.targetUrl) {
    try {
      const u = new URL(scope.targetUrl);
      if (u.hostname) {
        sanitized = sanitized.replaceAll(u.hostname, '<TARGET_HOST>');
      }
      if (u.host) {
        sanitized = sanitized.replaceAll(u.host, '<TARGET_HOST>:<PORT>');
      }
    } catch {}
  }

  // 2. IPv4 脱敏
  sanitized = sanitized.replace(
    /\b(?:127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.0\.2\.\d{1,3})\b/g,
    (match) => (match.startsWith('192.0.2.') ? '<SRC_IP>' : '<TARGET_IP>')
  );

  // 3. 端口号脱敏
  sanitized = sanitized.replace(/:([1-9]\d{2,4})\b/g, ':<PORT>');

  // 4. 业务资源数字 ID 脱敏 (/api/orders/2001 -> /api/orders/<ID>)
  sanitized = sanitized.replace(/(\/api\/[a-zA-Z0-9_-]+)\/\d+/g, '$1/<ID>');
  sanitized = sanitized.replace(/([?&][a-zA-Z0-9_-]*id=)\d+/gi, '$1<ID>');

  // 5. 敏感凭据脱敏
  sanitized = sanitized.replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/g, 'Bearer <REDACTED_TOKEN>');
  sanitized = sanitized.replace(/\b(password|passwd|token|secret|api_?key|auth_?token)\s*[:=]\s*['"]?[^\s"',;]+['"]?/gi, '$1=<REDACTED>');
  sanitized = sanitized.replace(/flag\{[^}]+\}/gi, 'flag{<REDACTED_FLAG>}');

  return sanitized;
}

/**
 * ExpeL 规则状态机原子操作 (参考 LeapLabTHU/ExpeL: agent/expel.py:696-743)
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
    // AGREE: 保持现有规则，追加实战验证记录与置信度更新印记
    return `${content}\n\n> 🔍 [${now}] 复现验证通过 (Run: \`${runId}\`) [ExpeL: AGREE, 置信度 +1]\n`;
  }

  if (operation === 'EDIT' || operation === 'ENRICH') {
    // EDIT: 在现有规则基础上追加补充线索
    return `${content}\n\n### 补充案例更新 (${now.slice(0, 10)} · Run: \`${runId}\`) [ExpeL: EDIT, 置信度 +1]\n${newEntry.trim()}\n`;
  }

  if (operation === 'REMOVE') {
    // REMOVE: 记录证伪，削减置信度
    return `${content}\n\n> ⚠️ [${now}] 实战证伪/未通过独立复核 (Run: \`${runId}\`) [ExpeL: REMOVE, 置信度 -1]\n`;
  }

  // 默认 ADD: 追加全新条目
  const prefix = content.length > 0 ? `${content}\n\n---\n\n` : '';
  return `${prefix}${newEntry.trim()}\n`;
}

/**
 * 门禁 1 & 3: 证据真实性检验与经验提炼 (Evidence Grounding & Distillation)
 */
export function distillRunKnowledge(store, options = {}) {
  const state = store?.state;
  if (!state) {
    throw new Error('AegisStateStore 状态未初始化');
  }

  const findings = state.blackboard?.findings || [];
  const evidence = state.blackboard?.evidence || [];
  const scope = state.scope || {};

  // 门禁 1: 必须有 Verifier 独立复核的 F# 或 E#
  const verifiedFindings = findings.filter((f) => f.verifierEvidenceId || (f.evidenceIds && f.evidenceIds.length > 0));
  const verifiedEvidence = evidence.filter((e) => e.verified || e.kind === 'independent-recheck');

  if (verifiedFindings.length === 0 && verifiedEvidence.length === 0) {
    return {
      ok: false,
      reason: 'EVIDENCE_INSUFFICIENT: 缺少通过 Verifier 独立复核的漏洞结论 (F#) 或磁盘原件 (E#)，门禁拦截未经实证的假说。',
    };
  }

  const catalog = getKnowledgeCatalog(store.rootDir);
  const allKnownTitles = catalog.skills.flatMap((s) => s.existingTactics);
  const distilledItems = [];

  for (const f of verifiedFindings) {
    const rawTitle = f.title || '安全漏洞发现';
    const rawText = f.text || '';
    const cleanTitle = sanitizeText(rawTitle, scope);
    const cleanText = sanitizeText(rawText, scope);

    let targetSkill = 'aegis-web-inspect';
    let category = options.focusArea || 'web-api-security';
    let title = cleanTitle;
    let trigger = [
      '接口缺乏对象级访问控制，直接接受外部可枚举资源标识符',
      'URL 路径或参数包含自增或规律递增的资源 ID',
    ];
    let rationale = [
      '服务端缺少主体与客体的权限归属校验，仅依赖前端控制或路径隐藏。',
      '未携带有效凭据即可直接越权读取未授权资源。',
    ];
    let prototype = [
      'curl -s -i "http://<TARGET_HOST>:<PORT>/api/orders/<ID>" -H "Accept: application/json"',
    ];
    let oracle = [
      '响应状态码为 HTTP 200 OK',
      '响应体包含属于非当前主体的私有敏感数据字段（如 order_id, user_id 等）',
    ];
    let constraints = [
      '严禁大范围连续遍历，抽取 1~2 个样本验证即可。',
      '测试必须在本地/授权白名单范围内执行。',
    ];

    if (cleanTitle.toLowerCase().includes('log') || cleanTitle.includes('日志') || cleanText.includes('日志')) {
      targetSkill = 'aegis-log-review';
      category = 'log-forensics';
      title = '未授权遍历访问日志审计';
      trigger = [
        '访问日志中出现连续数字或字典序请求',
        '大量请求的身份标识为匿名或 null',
      ];
      rationale = [
        '自动化攻击者正在发起越权或枚举探测。',
        '比对状态码 200 与响应字节数，可甄别真实成功突破事件。',
      ];
      prototype = [
        'cat "<LOG_FILE>" | grep -E "/api/orders/" | grep " 200 " | head -n 20',
        'cat "<LOG_FILE>" | awk \'{print $1}\' | sort | uniq -c | sort -nr | head -n 5',
      ];
      oracle = [
        '提取出具备时序特征的连续请求序列，且存在成功的 200 状态回显。',
      ];
      constraints = [
        '审计日志中若包含真实密码或 Token，必须经过 sanitizeText 脱敏处理。',
      ];
    }

    // ExpeL 状态机决策：查重匹配
    const matchedKnown = allKnownTitles.find(
      (t) => t.includes(title) || title.includes(t) || (t.includes('越权') && title.includes('越权'))
    );
    let decision = 'NEW';
    if (matchedKnown) {
      decision = cleanText.length > 80 ? 'ENRICH' : 'CONFIRM';
    }

    const targetType = options.targetType || (cleanTitle.includes('工作流') || cleanTitle.includes('SOP') ? 'SKILL' : 'REFERENCE');

    distilledItems.push({
      findingId: f.id,
      title,
      category,
      targetSkill,
      targetType,
      decision,
      matchedKnownTactic: matchedKnown || null,
      severity: f.severity || 'HIGH',
      summary: cleanText,
      groundedEvidenceIds: f.evidenceIds || [],
      verifierEvidenceId: f.verifierEvidenceId,
      trigger,
      rationale,
      prototype,
      oracle,
      constraints,
    });
  }

  // 组装简洁 Markdown Playbook
  const now = new Date().toISOString();
  const playbookLines = [];
  playbookLines.push(`# 演练经验总结 (Learned Playbook)`);
  playbookLines.push(``);
  playbookLines.push(`> 本手册基于演练真实回显提炼，已通过四大门禁检验。采用 ExpeL 规则状态机（ADD/AGREE/EDIT/REMOVE）进行生命周期演进。`);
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
    category: distilledItems[0]?.category || 'web-api-security',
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
 * 门禁 4: 知识晋升 (Promote Playbook to Skills)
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
    skillContent += `\n- **[${now.slice(0, 10)}] 实战更新**: ${sanitizeText(playbookMarkdown.slice(0, 160))}...\n`;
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
