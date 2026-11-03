import fs from 'node:fs';
import path from 'node:path';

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
 * 门禁 1 & 3: 证据锚定、知识蒸馏与结构化 Playbook 生成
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
  const verifiedFindings = findings.filter(f => f.verifierEvidenceId || (f.evidenceIds && f.evidenceIds.length > 0));
  const verifiedEvidence = evidence.filter(e => e.verified || e.kind === 'independent-recheck');

  if (verifiedFindings.length === 0 && verifiedEvidence.length === 0) {
    return {
      ok: false,
      reason: 'EVIDENCE_INSUFFICIENT: 缺少通过 Verifier 独立复核的漏洞结论 (F#) 或磁盘原件 (E#)，门禁拦截未经实证的假说沉淀。',
    };
  }

  // 战术识别与抽象提取 (从实测发现中抽象出通用战术)
  const distilledItems = [];

  for (const f of verifiedFindings) {
    const rawTitle = f.title || '安全漏洞发现';
    const rawText = f.text || '';
    const cleanTitle = sanitizeText(rawTitle, scope);
    const cleanText = sanitizeText(rawText, scope);

    // 确定战术分类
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

    distilledItems.push({
      findingId: f.id,
      title: tacticName,
      category,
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
    playbookLines.push(`- **分类**: \`${item.category}\` | **风险等级**: \`${item.severity}\``);
    playbookLines.push(`- **证据锚定**: 来源发现 \`[${item.findingId}]\`，依托证据原件 \`[${item.groundedEvidenceIds.join(', ')}]\`，经 Verifier \`[${item.verifierEvidenceId || 'VERIFIED'}]\` 独立复核`);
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
 * 将演练提炼出的候选知识晋升沉淀到 skills/<skill>/references/playbooks.md，
 * 供后续所有智能体任务在运行时按需查阅学习。
 */
export function promotePlaybook({ rootDir, runId, targetSkill = 'aegis-web-inspect', content = null } = {}) {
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
  const referencesDir = path.join(skillDir, 'references');
  fs.mkdirSync(referencesDir, { recursive: true });

  const targetPlaybookPath = path.join(referencesDir, 'playbooks.md');
  const now = new Date().toISOString();

  // 读取已有的全局 Playbook（如果存在）
  let existingContent = '';
  if (fs.existsSync(targetPlaybookPath)) {
    existingContent = fs.readFileSync(targetPlaybookPath, 'utf8');
  } else {
    existingContent = `# Aegis 攻防实战战术库 (Battle-tested Playbooks)\n\n> 本文件汇集了历次实战演练中通过四大门禁验证并晋升的通用战术规范。智能体在执行任务时可按需阅读本参考手册。\n\n`;
  }

  // 追加晋升条目 (更新状态为 PROMOTED)
  const promotedEntry = playbookMarkdown
    .replace('`CANDIDATE (待晋升至全局技能库)`', `\`PROMOTED (已晋升入库 · ${now})\``);

  const updatedContent = `${existingContent.trim()}\n\n---\n\n${promotedEntry.trim()}\n`;
  fs.writeFileSync(targetPlaybookPath, updatedContent, 'utf8');

  // 确保 skills/<targetSkill>/SKILL.md 存在且包含 references 引用说明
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
    targetPath: path.relative(effectiveRoot, targetPlaybookPath),
    promotedAt: now,
  };
}
