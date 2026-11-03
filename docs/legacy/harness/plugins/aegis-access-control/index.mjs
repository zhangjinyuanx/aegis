/**
 * @aegis/dsh-plugin-access-control
 *
 * Aegis 命令与参数白名单访问控制插件（DeepSeek Harness 独立插件）
 * 作用：通过 ctx.tools.guard(...) 在任何工具执行前检查命令、参数和访问目标。
 *      无需修改主程序或其他插件代码，直接挂载即可单调收紧执行权限。
 */

export const name = 'aegis-access-control';
export const inject = ['tools'];

// 默认安全策略：同时支持严格白名单模式（适合安全测试/受控沙箱）与高危黑名单模式（适合日常写代码/运维）
export const DEFAULT_ACCESS_POLICY = {
  enabled: true,
  mode: 'whitelist', // 'whitelist'（仅放行 allowedCommands）| 'blacklist'（放行常规命令，仅拦截 blockedCommands）
  blockShellChaining: true,
  allowedCommands: [
    'curl',
    'grep',
    'cat',
    'head',
    'tail',
    'wc',
    'ls',
    'jq',
    'awk',
    'sed',
    'echo',
  ],
  blockedCommands: [
    'sudo',
    'su',
    'rm',
    'mkfs',
    'dd',
    'shutdown',
    'reboot',
    'chmod',
    'chown',
  ],
  blockedArgPatterns: [
    'rm\\s+-[rf]+\\s+/',
    'git\\s+push\\s+--force',
    'chmod\\s+777',
  ],
  allowedHosts: ['127.0.0.1', 'localhost'], // 传空数组 [] 则不限制访问域名
  forbiddenPaths: [
    '/etc/shadow',
    '/etc/passwd',
    '.credentials.yaml',
    'auth.json',
    '.ssh',
    '.env',
  ],
};

/**
 * 校验单条命令与参数是否符合访问控制策略
 * @param {string} rawCommand 待执行的命令行字符串
 * @param {object} policy 当前生效的访问控制策略
 * @returns {{ allowed: boolean, bin: string, rule: string, reason: string }}
 */
export function evaluateCommandAccess(rawCommand, policy = DEFAULT_ACCESS_POLICY) {
  const cmdLine = String(rawCommand ?? '').trim();
  if (!cmdLine) {
    return {
      allowed: false,
      bin: '(empty)',
      rule: 'EMPTY_CMD',
      reason: '访问控制拦截：禁止执行空命令',
    };
  }

  const tokens = cmdLine.split(/\s+/);
  const bin = tokens[0].replace(/^.*\//, '');

  if (!policy.enabled) {
    return {
      allowed: true,
      bin,
      rule: 'POLICY_DISABLED',
      reason: '访问控制策略已临时关闭（放行）',
    };
  }

  // 规则 1：拦截危险的命令拼接、后台执行、命令替换与写盘重定向
  if (policy.blockShellChaining && /[;&|`]|(\$\()|>>?/.test(cmdLine)) {
    return {
      allowed: false,
      bin,
      rule: 'SHELL_CHAINING_BLOCKED',
      reason: `访问控制拦截：参数包含非法的命令拼接、替换或重定向符号 -> "${cmdLine}"`,
    };
  }

  // 规则 2：命令白名单 / 黑名单检查
  const mode = policy.mode || 'whitelist';
  if (mode === 'blacklist') {
    const blacklist = new Set(policy.blockedCommands || DEFAULT_ACCESS_POLICY.blockedCommands);
    if (blacklist.has(bin)) {
      return {
        allowed: false,
        bin,
        rule: 'COMMAND_IN_BLACKLIST',
        reason: `访问控制拦截：命令 "${bin}" 属于高危黑名单命令（禁止执行: ${[...blacklist].join(', ')}）`,
      };
    }
  } else {
    const whitelist = new Set(policy.allowedCommands || DEFAULT_ACCESS_POLICY.allowedCommands);
    if (!whitelist.has(bin)) {
      return {
        allowed: false,
        bin,
        rule: 'COMMAND_NOT_IN_WHITELIST',
        reason: `访问控制拦截：命令 "${bin}" 不在白名单中（仅允许: ${[...whitelist].join(', ')}）`,
      };
    }
  }

  // 规则 3：危险子命令与参数正则拦截（例如 git push --force、rm -rf / 等）
  for (const pattern of policy.blockedArgPatterns || DEFAULT_ACCESS_POLICY.blockedArgPatterns || []) {
    try {
      const regex = new RegExp(pattern, 'i');
      if (regex.test(cmdLine)) {
        return {
          allowed: false,
          bin,
          rule: 'DANGEROUS_ARG_BLOCKED',
          reason: `访问控制拦截：命令参数命中高危规则 /${pattern}/ -> "${cmdLine}"`,
        };
      }
    } catch {}
  }

  // 规则 4：敏感系统路径与凭证文件保护
  for (const sensitive of policy.forbiddenPaths || DEFAULT_ACCESS_POLICY.forbiddenPaths) {
    if (cmdLine.includes(sensitive)) {
      return {
        allowed: false,
        bin,
        rule: 'SENSITIVE_PATH_BLOCKED',
        reason: `访问控制拦截：参数试图访问受保护的敏感路径 "${sensitive}"`,
      };
    }
  }

  // 规则 5：网络请求目标主机范围检查（当 allowedHosts 非空时生效；传 [] 则不限制域名）
  const hostList = policy.allowedHosts ?? DEFAULT_ACCESS_POLICY.allowedHosts;
  if (Array.isArray(hostList) && hostList.length > 0) {
    const urlMatches = cmdLine.match(/https?:\/\/([^\s/:]+)/gi) || [];
    const allowedHosts = new Set(hostList);
    for (const rawUrl of urlMatches) {
      try {
        const parsed = new URL(rawUrl);
        if (!allowedHosts.has(parsed.hostname)) {
          return {
            allowed: false,
            bin,
            rule: 'OUT_OF_SCOPE_TARGET',
            reason: `访问控制拦截：目标主机 "${parsed.hostname}" 超出允许范围（仅允许: ${[...allowedHosts].join(', ')}）`,
          };
        }
      } catch {
        return {
          allowed: false,
          bin,
          rule: 'MALFORMED_TARGET_URL',
          reason: `访问控制拦截：无法解析的目标 URL "${rawUrl}"`,
        };
      }
    }
  }

  return {
    allowed: true,
    bin,
    rule: 'WHITELIST_PASS',
    reason: `访问控制校验通过：命令 "${bin}" 及参数符合安全策略`,
  };
}

export function apply(ctx, config = {}) {
  const runtime = (globalThis.__AEGIS_RUNTIME__ ??= {});
  runtime.accessPolicy = {
    ...DEFAULT_ACCESS_POLICY,
    ...config,
    allowedCommands: [...(config.allowedCommands ?? DEFAULT_ACCESS_POLICY.allowedCommands)],
    blockedCommands: [...(config.blockedCommands ?? DEFAULT_ACCESS_POLICY.blockedCommands)],
    blockedArgPatterns: [...(config.blockedArgPatterns ?? DEFAULT_ACCESS_POLICY.blockedArgPatterns)],
    allowedHosts: [...(config.allowedHosts ?? DEFAULT_ACCESS_POLICY.allowedHosts)],
    forbiddenPaths: [...(config.forbiddenPaths ?? DEFAULT_ACCESS_POLICY.forbiddenPaths)],
  };
  runtime.accessAuditLog ??= [];
  runtime.evaluateCommandAccess = (cmd) => evaluateCommandAccess(cmd, runtime.accessPolicy);

  const recordAudit = (entry) => {
    const row = {
      id: `AC-${runtime.accessAuditLog.length + 1}`,
      time: new Date().toISOString(),
      ...entry,
    };
    runtime.accessAuditLog.unshift(row);
    if (runtime.accessAuditLog.length > 100) runtime.accessAuditLog.length = 100;

    // 若被拦截且存在 Aegis 状态黑板，自动同步写入一条 R# 门禁拦截记录
    if (row.decision === 'DENY' && runtime.store) {
      try {
        runtime.store.addReview({
          stage: 'ADMISSION',
          taskId: row.taskId || 'ACL',
          targetRef: row.command || row.tool || 'cmd',
          verdict: 'REJECT',
          reason: row.reason,
          evidenceIds: [],
        });
      } catch {}
    }
    return row;
  };
  runtime.recordAccessAudit = recordAudit;

  // 核心挂载点：向 DeepSeek Harness 全局工具服务注册 guard 拦截器
  ctx.tools.guard((exec) => {
    const role = runtime.agentRoles?.get(exec.agent?.id) || 'lead';
    const args = exec.arguments || {};

    // 针对命令行执行工具（bash）进行命令与参数白名单检查
    if (exec.name === 'bash') {
      const cmdLine = String(args.command ?? '');
      const verdict = evaluateCommandAccess(cmdLine, runtime.accessPolicy);
      recordAudit({
        role,
        tool: 'bash',
        command: cmdLine,
        bin: verdict.bin,
        decision: verdict.allowed ? 'ALLOW' : 'DENY',
        rule: verdict.rule,
        reason: verdict.reason,
      });
      if (!verdict.allowed) {
        return `AEGIS_ACCESS_DENIED [${verdict.rule}]: ${verdict.reason}`;
      }
    }

    // 针对网页抓取工具（web_fetch）检查目标是否在授权靶场范围内
    if (exec.name === 'web_fetch' && args.url) {
      const verdict = evaluateCommandAccess(`curl ${args.url}`, runtime.accessPolicy);
      recordAudit({
        role,
        tool: 'web_fetch',
        command: `GET ${args.url}`,
        bin: 'web_fetch',
        decision: verdict.allowed ? 'ALLOW' : 'DENY',
        rule: verdict.rule,
        reason: verdict.reason,
      });
      if (!verdict.allowed) {
        return `AEGIS_ACCESS_DENIED [${verdict.rule}]: ${verdict.reason}`;
      }
    }

    // 针对文件读取工具（read）检查是否触碰敏感凭证路径
    if (exec.name === 'read' && args.file_path) {
      const filePath = String(args.file_path);
      for (const sensitive of runtime.accessPolicy.forbiddenPaths) {
        if (filePath.includes(sensitive)) {
          const reason = `访问控制拦截：禁止读取受保护路径 "${sensitive}"`;
          recordAudit({
            role,
            tool: 'read',
            command: `read ${filePath}`,
            bin: 'read',
            decision: 'DENY',
            rule: 'SENSITIVE_PATH_BLOCKED',
            reason,
          });
          return `AEGIS_ACCESS_DENIED [SENSITIVE_PATH_BLOCKED]: ${reason}`;
        }
      }
    }

    return undefined;
  });
}

