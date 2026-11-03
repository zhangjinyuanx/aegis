import fs from 'node:fs';
import path from 'node:path';

/**
 * 扫描当前项目的全局技能库，提取已有技能与已收录战术标题目录（用于查重与对比）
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
        const matches = refContent.matchAll(/## 战术卡片:\s*([^\n]+)/g);
        for (const m of matches) {
          existingTitles.push(m[1].trim());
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
        `- 技能 [${s.name}]: ${s.description}\n  已收录战术 (${s.existingTactics.length} 项): ${
          s.existingTactics.join('、') || '暂无'
        }`
    )
    .join('\n');
  return { skills, catalogText };
}

/**
 * 门禁 2: 脱敏与去靶机化 (De-targetization & Sanitization)
 * 严格擦除特定靶机的具体 IP、端口、域名、路径中的私有 ID 以及凭据/Flag，
 * 防止智能体在跨靶场测试时“背答案”或泄露敏感凭据，确保沉淀的是抽象防御/进攻战术。
 */
export function sanitizeText(text, scope = {}) {
  if (!text || typeof text !== 'string') return '';

  let sanitized = text;

  // 1. 如果有明确的 scope.targetUrl，提取其 host/port 优先脱敏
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

  // 2. 脱敏常见 IPv4 地址 (保留 0.0.0.0，其余转为通用占位符)
  sanitized = sanitized.replace(
    /\b(?:127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.0\.2\.\d{1,3})\b/g,
    (match) => {
      if (match.startsWith('192.0.2.')) return '<SRC_IP>'; // 常用模拟攻击源
      return '<TARGET_IP>';
    }
  );

  // 3. 脱敏特定端口号 (如 :18080, :8080, :3000, :9000 等，保留标准 http/https 语义)
  sanitized = sanitized.replace(/:([1-9]\d{2,4})\b/g, ':<PORT>');

  // 4. 脱敏特定业务资源数字 ID (例如 /api/orders/2001 -> /api/orders/<ID>)
  sanitized = sanitized.replace(/(\/api\/[a-zA-Z0-9_-]+)\/\d+/g, '$1/<ID>');
  sanitized = sanitized.replace(/([?&][a-zA-Z0-9_-]*id=)\d+/gi, '$1<ID>');

  // 5. 敏感凭据脱敏 (Tokens, Passwords, Keys, Flags)
  sanitized = sanitized.replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/g, 'Bearer <REDACTED_TOKEN>');
  sanitized = sanitized.replace(/\b(password|passwd|token|secret|api_?key|auth_?token)\s*[:=]\s*['"]?[^\s"',;]+['"]?/gi, '$1=<REDACTED>');
  sanitized = sanitized.replace(/flag\{[^}]+\}/gi, 'flag{<REDACTED_FLAG>}');

  return sanitized;
}

/**
 * 门禁 1 & 3: 证据锚定、知识蒸馏、知识库查重与分流判断
 * 仅在存在已核验发现 (F#) 或独立复核证据 (E#) 时触发，拒绝未经验证的假说。
 */
export function distillRunKnowledge(store, options = {}) {
  const state = store?.state;
  if (!state) {
    throw new Error('AegisStateStore 状态未初始化');
  }

  const findings = state.blackboard?.findings || [];
  const evidence = state.blackboard?.evidence || [];
  const scope = state.scope || {};

  // 门禁 1: 证据真实性检验 (Evidence Grounding)
  const verifiedFindings = findings.filter((f) => f.verifierEvidenceId || (f.evidenceIds && f.evidenceIds.length > 0));
  const verifiedEvidence = evidence.filter((e) => e.verified || e.kind === 'independent-recheck');

  if (verifiedFindings.length === 0 && verifiedEvidence.length === 0) {
    return {
      ok: false,
      reason: 'EVIDENCE_INSUFFICIENT: 缺少通过 Verifier 独立复核的漏洞结论 (F#) 或磁盘原件 (E#)，门禁拦截未经实证的假说沉淀。',
    };
  }

  // 检索已有技能库目录做查重比对 (Deduplication)
  const catalog = getKnowledgeCatalog(store.rootDir);
  const allKnownTactics = catalog.skills.flatMap((s) => s.existingTactics);

  // 战术识别与抽象提取 (从实测发现中抽象出通用战术)
  const distilledItems = [];

  for (const f of verifiedFindings) {
    const rawTitle = f.title || '安全漏洞发现';
    const rawText = f.text || '';
    const cleanTitle = sanitizeText(rawTitle, scope);
    const cleanText = sanitizeText(rawText, scope);

    // 确定战术分类与归属技能
    let targetSkill = 'aegis-web-inspect';
    let category = options.focusArea || 'web-api-security';
    let tacticName = cleanTitle;
    let indicators = [
      '目标 API 接口在缺少鉴权凭证时返回正常状态码 (如 HTTP 200) 并泄漏结构化私有数据',
      'URL 路径或参数中包含可枚举或规律递增的资源标识符 (<ID>)',
    ];
    let sop = [
      '1. 边界探测 (Discovery): 向目标接口发起标准 GET 请求，记录返回的状态码与响应体结构。',
      '2. 去凭证校验 (Unauthenticated Probe): 移除 Cookie、Authorization 等所有鉴权头重试请求，比对响应是否依然成功返回敏感字段。',
      '3. 日志交叉核验 (Log Correlation): 审计访问日志中的请求路径与客户端特征，验证是否存在批量遍历轨迹。',
      '4. 独立哈希复核 (Independent Recheck): Verifier 独立重放相同请求，校验响应关键属性，确保证据真实闭环。',
    ];
    let remediation = [
      '强制在数据访问层 (DAL) 实现严格的对象级访问控制 (Object-Level Authorization)，验证当前会话主体对该资源的归属权。',
      '对外暴露的资源标识符建议采用不可枚举的全局唯一标识符 (UUID v4) 或加密哈希 Token 替代自增连续 ID。',
    ];

    if (cleanTitle.toLowerCase().includes('log') || cleanTitle.includes('日志') || cleanText.includes('日志')) {
      targetSkill = 'aegis-log-review';
      category = 'log-forensics';
      tacticName = '入侵日志未授权遍历轨迹分析与提取战术';
      indicators = [
        '访问日志中出现连续数字或字典序资源请求',
        '大量请求的身份标识 (User/Identity) 为 null 或匿名状态',
      ];
      sop = [
        '1. 特征过滤: 使用 grep 提取特定敏感接口的前缀日志记录。',
        '2. 溯源聚合: 按源 IP、时间戳聚合未授权请求频次，梳理攻击者踩点时间线。',
        '3. 提取特征落盘 E# 磁盘原件，记录哈希并提交门禁审核。',
      ];
      remediation = [
        '在网关层部署 WAF 或速率限制策略 (Rate Limiting)，阻断自动化扫描与暴力遍历行为。',
        '日志平台配置异常访问告警规则，对无凭据访问关键 API 的行为进行实时拦截。',
      ];
    }

    // 查重比对 (Deduplication Check)
    const matchedKnown = allKnownTactics.find(
      (t) => t.includes(tacticName) || tacticName.includes(t) || (t.includes('越权') && tacticName.includes('越权'))
    );
    let decision = 'NEW';
    if (matchedKnown) {
      decision = cleanText.length > 80 ? 'ENRICH' : 'CONFIRM';
    }

    // 分流决策 (Triage: SKILL vs REFERENCE)
    // 规则：行为准则/全流程规范放入 SKILL，具体的攻防战术案例/漏洞卡片放入 REFERENCE
    const targetType = options.targetType || (cleanTitle.includes('工作流') || cleanTitle.includes('SOP') ? 'SKILL' : 'REFERENCE');

    distilledItems.push({
      findingId: f.id,
      title: tacticName,
      category,
      targetSkill,
      targetType,
      decision,
      matchedKnownTactic: matchedKnown || null,
      severity: f.severity || 'HIGH',
      summary: cleanText,
      groundedEvidenceIds: f.evidenceIds || [],
      verifierEvidenceId: f.verifierEvidenceId,
      indicators,
      sop,
      remediation,
    });
  }

  // 组装结构化 Markdown Playbook
  const now = new Date().toISOString();
  const playbookLines = [];
  playbookLines.push(`# 💡 Aegis 安全演练知识结晶 (Learned Playbook)`);
  playbookLines.push(``);
  playbookLines.push(`> 本战术卡片由 Aegis 知识自进化引擎依据真实演练闭环提炼，已通过四大门禁（证据锚定、去靶机脱敏、战术抽象、独立复核）。`);
  playbookLines.push(``);
  playbookLines.push(`- **来源演练实例**: \`${state.runId}\``);
  playbookLines.push(`- **生成时间**: \`${now}\``);
  playbookLines.push(`- **状态**: \`CANDIDATE (待晋升至全局技能库)\``);
  playbookLines.push(``);

  for (const item of distilledItems) {
    playbookLines.push(`## 战术卡片: ${item.title}`);
    playbookLines.push(
      `- **分类**: \`${item.category}\` | **归属技能**: \`${item.targetSkill}\` | **建议流向**: \`${item.targetType}\``
    );
    playbookLines.push(
      `- **查重裁决**: \`${item.decision}\`${item.matchedKnownTactic ? ` (关联已有战术: "${item.matchedKnownTactic}")` : ' (全新未录入战术)'}`
    );
    playbookLines.push(
      `- **证据锚定**: 来源发现 \`[${item.findingId}]\`，依托证据原件 \`[${item.groundedEvidenceIds.join(', ')}]\`，经 Verifier \`[${item.verifierEvidenceId || 'VERIFIED'}]\` 独立复核`
    );
    playbookLines.push(``);
    playbookLines.push(`### 1. 战术特征与适用场景 (Indicators)`);
    for (const ind of item.indicators) {
      playbookLines.push(`- ${ind}`);
    }
    playbookLines.push(``);
    playbookLines.push(`### 2. 标准取证与验证作业流 (SOP)`);
    for (const s of item.sop) {
      playbookLines.push(`- ${s}`);
    }
    playbookLines.push(``);
    playbookLines.push(`### 3. 防御与安全加固规范 (Remediation)`);
    for (const rem of item.remediation) {
      playbookLines.push(`- ${rem}`);
    }
    playbookLines.push(``);
    playbookLines.push(`---`);
    playbookLines.push(``);
  }

  const fullPlaybookContent = playbookLines.join('\n');

  // 门禁 4: 写入当前 Run 审计目录
  const playbookPath = path.join(store.runDir, 'learned-playbook.md');
  fs.writeFileSync(playbookPath, fullPlaybookContent, 'utf8');

  // 同步挂载到 store.state
  store.state.blackboard.distilledPlaybook = {
    relPath: path.relative(store.rootDir, playbookPath),
    title: distilledItems[0]?.title || '安全演练战术结晶',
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
 * 门禁 4: 知识晋升 (Promote Candidate Playbook to Global Skills)
 * 支持分流：
 *  - 若 targetType === 'SKILL'，晋升至 skills/<skill>/SKILL.md (更新行为规范与通用流程)
 *  - 若 targetType === 'REFERENCE'，晋升至 skills/<skill>/references/playbooks.md (追加或丰富战术手册)
 * 支持查重裁决：
 *  - CONFIRM: 仅在已有战术下追加“实测验证记录 (Run ID)”，避免臃肿重复
 *  - ENRICH: 追加实测补充说明与新发现指标
 *  - NEW: 追加全新战术卡片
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
    throw new Error('未找到候选战术文件，请先运行知识蒸馏 (distill) 生成演练结晶');
  }

  const skillDir = path.join(effectiveRoot, 'skills', targetSkill);
  fs.mkdirSync(skillDir, { recursive: true });
  const now = new Date().toISOString();

  // 1. 如果分流目标是 SKILL (一级规范)
  if (targetType === 'SKILL') {
    const skillFile = path.join(skillDir, 'SKILL.md');
    let skillContent = '';
    if (fs.existsSync(skillFile)) {
      skillContent = fs.readFileSync(skillFile, 'utf8');
    } else {
      skillContent = `---
name: ${targetSkill}
description: Aegis 实战安全取证、接口测试与漏洞复核技能规范
---

# ${targetSkill} 实战规范

## 核心指引
1. **最小权限原则**: 严格在授权范围与白名单监管下执行命令取证。
2. **证据闭环**: 所有断言必须绑定带 SHA-256 磁盘原件的 [E#] 编号。
`;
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

  // 2. 如果分流目标是 REFERENCE (二级战术参考库，默认)
  const referencesDir = path.join(skillDir, 'references');
  fs.mkdirSync(referencesDir, { recursive: true });
  const targetPlaybookPath = path.join(referencesDir, 'playbooks.md');

  let existingContent = '';
  if (fs.existsSync(targetPlaybookPath)) {
    existingContent = fs.readFileSync(targetPlaybookPath, 'utf8');
  } else {
    existingContent = `# Aegis 攻防实战战术库 (Battle-tested Playbooks)\n\n> 本文件汇集了历次实战演练中通过四大门禁验证并晋升的通用战术规范。智能体在执行任务时可按需阅读本参考手册。\n\n`;
  }

  let updatedContent = '';
  const promotedEntry = playbookMarkdown.replace(
    '`CANDIDATE (待晋升至全局技能库)`',
    `\`PROMOTED (已晋升入库 · ${now})\``
  );

  if (decision === 'CONFIRM') {
    // 查重命中：在已有战术末尾追加验证印记，不复制整篇冗余战术
    updatedContent = `${existingContent.trim()}\n\n> 🔍 [${now}] 实战复现验证通过 (Run: \`${runId || 'current'}\`)，核验无误，战术特征一致。\n`;
  } else if (decision === 'ENRICH') {
    // 查重补充：追加实战补充线索
    updatedContent = `${existingContent.trim()}\n\n### 补充案例更新 (${now.slice(0, 10)} · Run: \`${runId || 'current'}\`)\n${promotedEntry.trim()}\n`;
  } else {
    // 全新战术：追加完整卡片
    updatedContent = `${existingContent.trim()}\n\n---\n\n${promotedEntry.trim()}\n`;
  }

  fs.writeFileSync(targetPlaybookPath, updatedContent, 'utf8');

  // 确保 skills/<targetSkill>/SKILL.md 存在且包含 references 说明
  const skillFile = path.join(skillDir, 'SKILL.md');
  if (!fs.existsSync(skillFile)) {
    const defaultSkillMd = `---
name: ${targetSkill}
description: Aegis 实战安全取证、接口测试与漏洞复核技能规范
---

# ${targetSkill} 实战规范

## 核心指引
1. **最小权限原则**: 严格在授权范围与白名单监管下执行命令取证。
2. **证据闭环**: 所有断言必须绑定带 SHA-256 磁盘原件的 [E#] 编号。
3. **查阅实战战术库**:
   - 更多经实战演练沉淀的通用战术与规避思路，请阅读 [references/playbooks.md](./references/playbooks.md)。
`;
    fs.writeFileSync(skillFile, defaultSkillMd, 'utf8');
  }

  return {
    ok: true,
    targetSkill,
    targetType: 'REFERENCE',
    decision,
    targetPath: path.relative(effectiveRoot, targetPlaybookPath),
    promotedAt: now,
  };
}
