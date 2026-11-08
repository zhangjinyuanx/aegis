/**
 * @aegis/dsh-plugin-access-control
 *
 * 通用工具/命令与参数白名单访问控制插件（DeepSeek Harness 独立插件）
 *
 * 核心设计：
 * 1. 工具/命令级控制（allowed）：决定某个命令或工具是否允许被调用；
 * 2. 按工具独立开关的参数白名单（argWhitelistEnabled + allowedArgs）：
 *    - 若某个工具/命令开启了 argWhitelistEnabled: true，则其后面的参数（如请求目标地址、操作文件路径、子命令）
 *      必须命中该命令专属的 allowedArgs 白名单；
 *    - 若某个工具/命令设为 argWhitelistEnabled: false（不开启），则跳过该命令的参数白名单检查，不限制其操作对象。
 * 3. 全局底线防护：可选阻断危险 Shell 拼接符（; | & $() >）与系统高危敏感路径（/etc/shadow, .ssh 等）。
 */

import z from '@deepseek-ai/schemastery';

export const name = 'aegis-access-control';
export const inject = ['tools'];

/**
 * 默认工具与命令访问控制策略
 * 每个命令都可以独立配置：
 * - allowed: 是否允许执行该命令
 * - argWhitelistEnabled: 是否开启该命令后面的参数/目标地址白名单检查
 * - allowedArgs: 开启参数白名单时允许的目标地址、路径前缀、子命令或正则表达式
 */

// 本地目标地址白名单（curl / web_fetch / nmap 默认允许访问本机与本地虚拟网段靶场）
const LOCAL_TARGETS = ['http://127.0.0.1', 'http://localhost', '127.0.0.1', 'localhost', '192.168.98.', 'http://192.168.98.'];

// 默认开启"参数白名单"的命令：命令名 -> [允许的参数/目标, 说明]
const ARG_WHITELISTED_COMMANDS = {
  curl: [LOCAL_TARGETS, '网络请求工具（开启参数白名单以限制允许访问的目标地址）'],
  web_fetch: [LOCAL_TARGETS, '内置网页抓取工具（限制允许抓取的目标地址）'],
  nmap: [LOCAL_TARGETS, '网络与端口扫描工具（限制允许扫描的目标地址）'],
  git: [['status', 'diff', 'log', 'branch', 'show'], '代码版本管理（开启参数白名单时仅允许只读子命令，禁止 push --force 等）'],
};

// 默认不开启参数白名单的命令（仅做命令级放行）：命令名 -> [预置建议白名单, 说明]
// 这些 allowedArgs 在 argWhitelistEnabled 为 false 时不参与判定，但保留为
// "用户事后打开该命令参数白名单"时可用的建议值，避免开关打开即全部拦截。
const PARAM_FREE_COMMANDS = {
  searchsploit: [['-m', '--json', '--cve', '-p', '-w', '-t'], 'Exploit-DB 漏洞库本地检索工具'],
  sqlmap: [LOCAL_TARGETS, 'SQL 注入漏洞自动化测试工具'],
  ffuf: [LOCAL_TARGETS, '高速 Web 路径与参数模糊测试工具'],
  nikto: [LOCAL_TARGETS, 'Web 服务器漏洞扫描工具'],
  cat: [['runs/', './logs/', 'docs/'], '查看文件内容（开启参数白名单时可限制仅允许读取的目录/文件）'],
  read: [['runs/', './logs/', 'docs/'], '内置文件读取工具（开启参数白名单时可限制仅允许读取的目录/文件）'],
  grep: [['runs/', './logs/'], '文本检索工具'],
  head: [[], '查看文件头部'],
  tail: [[], '查看文件尾部'],
  wc: [[], '行数与字符统计'],
  ls: [[], '列出目录内容'],
  jq: [[], 'JSON 解析工具'],
  awk: [[], '文本列处理工具'],
  sed: [[], '流式文本处理工具'],
  echo: [[], '输出文本'],
  base64: [[], 'Base64 编码与解码工具'],
  node: [[], 'Node.js 脚本执行（用于反混淆 JS 与多层编码转换）'],
  python3: [[], 'Python3 脚本执行（用于编码转换与数据分析）'],
  xxd: [[], '十六进制转储与还原工具'],
  tr: [[], '字符替换与清理工具'],
};

function buildDefaultCommandRules() {
  const rules = {};
  for (const [cmd, [allowedArgs, description]] of Object.entries(ARG_WHITELISTED_COMMANDS)) {
    rules[cmd] = { allowed: true, argWhitelistEnabled: true, allowedArgs: [...allowedArgs], description };
  }
  for (const [cmd, [allowedArgs, description]] of Object.entries(PARAM_FREE_COMMANDS)) {
    rules[cmd] = { allowed: true, argWhitelistEnabled: false, allowedArgs: [...allowedArgs], description };
  }
  return rules;
}

export const DEFAULT_ACCESS_POLICY = {
  enabled: false, // 默认停用访问控制策略，靶场测试环境中不进行拦截
  mode: 'whitelist', // 'whitelist'（仅允许 commandRules 中 allowed:true 的命令）| 'blacklist'（除 blockedCommands 外默认放行）
  blockShellChaining: true,
  commandRules: buildDefaultCommandRules(),
  blockedCommands: ['sudo', 'su', 'rm', 'mkfs', 'dd', 'shutdown', 'reboot', 'chmod', 'chown'],
  forbiddenPaths: ['/etc/shadow', '/etc/passwd', '.credentials.yaml', 'auth.json', '.ssh', '.env'],
  // 防自篡改保护路径：严禁 AI 通过命令行、write/edit 工具或本地接口修改插件配置与源码
  protectedConfigPaths: [
    'cordis.patch.yml',
    'cordis.yml',
    'aegis-access-control',
    '.dsh/profiles',
    '/aegis-acl-api',
    '/aegis-api/action',
  ],
};

/**
 * Harness 原生插件配置 Schema（由 Cordis 在插件激活时校验，并在设置界面自动暴露表单）
 *
 * 这里只声明"可覆盖的字段"，未填写的字段回落到 DEFAULT_ACCESS_POLICY 的内置默认值，
 * 因此空配置等价于启用内置默认策略，不会清空内置的 19 条命令规则。
 */
export const Config = z.object({
  enabled: z.boolean().description('策略总开关：关闭后本插件不做任何拦截'),
  mode: z.union([z.const('whitelist'), z.const('blacklist')]).description('白名单模式仅放行 commandRules 中 allowed 的命令；黑名单模式仅拦截 blockedCommands'),
  blockShellChaining: z.boolean().description('是否阻断 Shell 拼接符（; | & $() > >>）'),
  commandRules: z
    .dict(
      z.object({
        allowed: z.boolean().description('是否允许执行该命令'),
        argWhitelistEnabled: z.boolean().description('是否开启该命令的参数白名单检查'),
        allowedArgs: z.array(z.string()).description('允许的参数、目标地址、路径前缀、子命令或 /正则/'),
        description: z.string().description('规则说明'),
      })
    )
    .description('按命令名覆盖默认规则，例如 { curl: { allowedArgs: ["http://127.0.0.1"] } }'),
  blockedCommands: z.array(z.string()).default(null).description('黑名单命令列表（留空则使用内置默认值）'),
  forbiddenPaths: z.array(z.string()).default(null).description('禁止访问的敏感路径，子串匹配（留空则使用内置默认值）'),
});

// 常见的带参数值的短/长选项（例如 curl -X POST -H "Accept: */*" 中的 POST 和 Header 值本身不是目标地址对象）
const VALUE_TAKING_FLAGS = new Set([
  '-X', '--request', '-H', '--header', '-d', '--data', '--data-raw',
  '-m', '--max-time', '-A', '--user-agent', '-o', '--output',
  '-E', '-e', '-n', '-F',
  '-u', '--user', '-b', '--cookie', '-c', '--cookie-jar',
  '-p', '--ports', '-w', '--wordlist',
]);

/**
 * 保持引号包裹参数完整的命令行分词器
 * 例如: curl -X POST -H "Accept: application/json" http://127.0.0.1
 * 正确拆分为: ['curl', '-X', 'POST', '-H', '"Accept: application/json"', 'http://127.0.0.1']
 */
export function tokenizeCommandLine(cmd) {
  const str = String(cmd ?? '').trim();
  if (!str) return [];
  const tokens = [];
  const re = /[^\s"']+|"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'/g;
  let match;
  while ((match = re.exec(str)) !== null) {
    tokens.push(match[0]);
  }
  return tokens.length > 0 ? tokens : str.split(/\s+/);
}

/**
 * 归一化策略配置（兼容旧版 allowedCommands / allowedHosts 字段，统一转换为 commandRules）
 */
export function normalizeAccessPolicy(input = {}) {
  const baseRules = {};
  for (const [k, v] of Object.entries(DEFAULT_ACCESS_POLICY.commandRules)) {
    baseRules[k] = {
      allowed: Boolean(v.allowed),
      argWhitelistEnabled: Boolean(v.argWhitelistEnabled),
      allowedArgs: Array.isArray(v.allowedArgs) ? [...v.allowedArgs] : [],
      description: v.description || '',
    };
  }

  // 旧版兼容字段 allowedCommands / allowedHosts 仅在未提供新的 commandRules 时生效
  const legacyAllowedCommands = Array.isArray(input.allowedCommands) && !input.commandRules ? input.allowedCommands : null;
  const legacyAllowedHosts = Array.isArray(input.allowedHosts) && !input.commandRules ? input.allowedHosts : null;

  // 若传入了旧版 allowedCommands 数组，按数组同步各命令的 allowed 状态
  if (legacyAllowedCommands) {
    const allowedSet = new Set(legacyAllowedCommands);
    for (const k of Object.keys(baseRules)) {
      // web_fetch / read 由各自的内置工具开关控制，不受旧版 allowedCommands 影响
      if (k !== 'web_fetch' && k !== 'read') baseRules[k].allowed = allowedSet.has(k);
    }
    for (const cmd of legacyAllowedCommands) {
      if (!baseRules[cmd]) {
        baseRules[cmd] = { allowed: true, argWhitelistEnabled: false, allowedArgs: [], description: '自定义命令' };
      }
    }
  }

  // 若传入了旧版 allowedHosts，同步给 curl 和 web_fetch 的 allowedArgs
  if (legacyAllowedHosts) {
    const hostPatterns = legacyAllowedHosts.flatMap((h) => (h.startsWith('http') ? [h] : [`http://${h}`, `https://${h}`, h]));
    for (const cmd of ['curl', 'web_fetch']) {
      if (!baseRules[cmd]) continue;
      baseRules[cmd].argWhitelistEnabled = hostPatterns.length > 0;
      baseRules[cmd].allowedArgs = hostPatterns;
    }
  }

  // 合并显式传入的 commandRules（未提供的字段沿用默认值）
  for (const [cmd, rule] of Object.entries(input.commandRules && typeof input.commandRules === 'object' ? input.commandRules : {})) {
    if (!rule || typeof rule !== 'object') continue;
    const prev = baseRules[cmd] || { allowed: true, argWhitelistEnabled: false, allowedArgs: [], description: '' };
    baseRules[cmd] = {
      allowed: rule.allowed !== undefined ? Boolean(rule.allowed) : prev.allowed,
      argWhitelistEnabled: rule.argWhitelistEnabled !== undefined ? Boolean(rule.argWhitelistEnabled) : prev.argWhitelistEnabled,
      allowedArgs: Array.isArray(rule.allowedArgs) ? rule.allowedArgs.map((s) => String(s).trim()).filter(Boolean) : prev.allowedArgs,
      description: rule.description ?? prev.description ?? '',
    };
  }

  const boolOrDefault = (value, fallback) => (value !== undefined ? Boolean(value) : fallback);
  const listOrDefault = (value, fallback) => (Array.isArray(value) ? [...value] : [...fallback]);

  return {
    enabled: boolOrDefault(input.enabled, DEFAULT_ACCESS_POLICY.enabled),
    mode: input.mode || DEFAULT_ACCESS_POLICY.mode,
    blockShellChaining: boolOrDefault(input.blockShellChaining, DEFAULT_ACCESS_POLICY.blockShellChaining),
    commandRules: baseRules,
    allowedCommands: Object.entries(baseRules).filter(([, r]) => r.allowed).map(([cmd]) => cmd),
    blockedCommands: listOrDefault(input.blockedCommands, DEFAULT_ACCESS_POLICY.blockedCommands),
    forbiddenPaths: listOrDefault(input.forbiddenPaths, DEFAULT_ACCESS_POLICY.forbiddenPaths),
  };
}

/**
 * 判断单个参数/目标对象是否匹配某条白名单规则 pattern
 * 支持：
 * 1. 正则表达式：以 / 开头和结尾，如 /^https?:\/\/127\.0\.0\.1/
 * 2. 通配符：包含 *，如 http://127.0.0.1:* 或 *.log
 * 3. URL / 主机名匹配：如 pattern 为 127.0.0.1 或 http://127.0.0.1，自动匹配 http://127.0.0.1:18080/api
 * 4. 路径前缀 / 子命令精确或前缀匹配：如 runs/ 匹配 runs/2026/a.log，status 匹配 status
 */
export function matchArgPattern(targetArg, rawArgsOrPattern, maybePattern) {
  const pattern = maybePattern !== undefined ? maybePattern : rawArgsOrPattern;
  const pat = String(pattern ?? '').trim();
  const arg = String(targetArg ?? '').trim();
  if (!pat || !arg) return false;

  // 1. 正则模式 /.../
  if (pat.length > 2 && pat.startsWith('/') && pat.endsWith('/')) {
    try {
      const re = new RegExp(pat.slice(1, -1), 'i');
      return re.test(arg);
    } catch {
      return false;
    }
  }

  // 2. 通配符模式 *
  if (pat.includes('*')) {
    const escaped = pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    const re = new RegExp(`^${escaped}$`, 'i');
    return re.test(arg);
  }

  // 3. URL 与主机地址匹配
  if (/^https?:\/\//i.test(arg)) {
    try {
      const parsedArg = new URL(arg);
      if (arg.toLowerCase().startsWith(pat.toLowerCase())) return true;
      if (parsedArg.hostname.toLowerCase() === pat.toLowerCase()) return true;
      if (parsedArg.host.toLowerCase() === pat.toLowerCase()) return true;
    } catch {
      return false;
    }
  }

  // 4. 精确匹配或前缀匹配（如目录前缀 runs/、URL 前缀、子命令）
  if (arg === pat || arg.startsWith(pat)) return true;

  return false;
}

/**
 * 当某个命令开启了 argWhitelistEnabled: true 时，校验其后面的参数与操作对象是否在白名单中
 */
export function checkCommandArgWhitelist(bin, tokens, rawArgs, allowedArgs = []) {
  const cleanAllowed = (allowedArgs || []).map((s) => String(s).trim()).filter(Boolean);
  if (cleanAllowed.length === 0) {
    return {
      allowed: false,
      rule: 'ARG_WHITELIST_EMPTY',
      reason: `访问控制拦截：工具 "${bin}" 已开启参数白名单检查，但白名单列表为空（未放行任何参数）`,
    };
  }

  const argTokens = tokens.slice(1);
  if (argTokens.length === 0) {
    return {
      allowed: false,
      rule: 'ARG_REQUIRED_BY_WHITELIST',
      reason: `访问控制拦截：工具 "${bin}" 已开启参数白名单（仅允许参数/目标: ${cleanAllowed.join(', ')}），禁止无参调用`,
    };
  }

  // 提取命令行中的目标对象参数（排除选项开关如 -i, -s 以及带值选项如 -X GET 的紧随值）
  const targetObjects = [];
  for (let i = 0; i < argTokens.length; i += 1) {
    const tok = argTokens[i];
    if (VALUE_TAKING_FLAGS.has(tok)) {
      i += 1; // 跳过该选项紧跟的参数值
      continue;
    }
    if (tok.startsWith('-')) {
      continue; // 常规短/长选项开关
    }
    // 去掉首尾引号
    const unquoted = tok.replace(/^['"]|['"]$/g, '');
    if (unquoted) targetObjects.push(unquoted);
  }

  // 若全是选项开关而没有任何操作对象，直接检查整个 rawArgs 是否在白名单中
  if (targetObjects.length === 0) {
    const matchedRaw = cleanAllowed.some((pat) => matchArgPattern(rawArgs, pat));
    if (!matchedRaw) {
      return {
        allowed: false,
        rule: 'ARG_NOT_IN_WHITELIST',
        reason: `访问控制拦截：工具 "${bin}" 已开启参数白名单，参数 "${rawArgs}" 不在允许列表中（仅允许: ${cleanAllowed.join(', ')}）`,
      };
    }
    return {
      allowed: true,
      rule: 'ARG_WHITELIST_PASS',
      reason: `参数白名单校验通过：工具 "${bin}" 的参数符合白名单规则`,
    };
  }

  // 检查命令行中出现的所有 URL 目标是否全部在白名单内（防止 curl http://127.0.0.1 http://evil.com 夹带私货）
  const urlMatches = rawArgs.match(/https?:\/\/[^\s'"]+/gi) || [];
  for (const url of urlMatches) {
    const ok = cleanAllowed.some((pat) => matchArgPattern(url, pat));
    if (!ok) {
      return {
        allowed: false,
        rule: 'TARGET_ADDR_NOT_IN_WHITELIST',
        reason: `访问控制拦截：工具 "${bin}" 已开启参数白名单，目标地址 "${url}" 不在白名单中（仅允许: ${cleanAllowed.join(', ')}）`,
      };
    }
  }

  // 若第一个位置参数是子命令（如 git status diff），且命中白名单中的纯单词子命令，则放行该子命令
  const firstTarget = targetObjects[0];
  const matchedSubcommand = cleanAllowed.find(
    (pat) => /^[a-z0-9_-]+$/i.test(pat) && firstTarget === pat
  );

  if (matchedSubcommand) {
    return {
      allowed: true,
      rule: 'ARG_WHITELIST_PASS',
      reason: `参数白名单校验通过：工具 "${bin}" 的子命令 "${matchedSubcommand}" 在允许列表中`,
    };
  }

  // 对所有目标对象（如请求地址、文件路径、主机名）逐一校验，必须全部命中该工具的 allowedArgs 白名单
  for (const target of targetObjects) {
    const ok = cleanAllowed.some((pat) => matchArgPattern(target, pat));
    if (!ok) {
      return {
        allowed: false,
        rule: 'ARG_NOT_IN_WHITELIST',
        reason: `访问控制拦截：工具 "${bin}" 已开启参数白名单，目标参数 "${target}" 不在允许列表中（仅允许: ${cleanAllowed.join(', ')}）`,
      };
    }
  }

  return {
    allowed: true,
    rule: 'ARG_WHITELIST_PASS',
    reason: `参数白名单校验通过：工具 "${bin}" 的目标参数 (${targetObjects.join(', ')}) 均在允许列表中`,
  };
}

/**
 * 校验单条命令与参数是否符合访问控制策略
 * @param {string} rawCommand 待执行的命令行字符串
 * @param {object} rawPolicy 当前生效的访问控制策略
 * @returns {{ allowed: boolean, bin: string, rule: string, reason: string }}
 */
export function evaluateCommandAccess(rawCommand, rawPolicy = DEFAULT_ACCESS_POLICY) {
  const policy = normalizeAccessPolicy(rawPolicy);
  const cmdLine = String(rawCommand ?? '').trim();
  if (!cmdLine) {
    return {
      allowed: false,
      bin: '(empty)',
      rule: 'EMPTY_CMD',
      reason: '访问控制拦截：禁止执行空命令',
    };
  }

  const tokens = tokenizeCommandLine(cmdLine);
  const bin = tokens[0].replace(/^.*\//, '');
  const rawArgs = cmdLine.slice(tokens[0].length).trim();

  if (!policy.enabled) {
    return {
      allowed: true,
      bin,
      rule: 'POLICY_DISABLED',
      reason: '访问控制总开关已临时关闭（放行）',
    };
  }

  // 第 1 关：拦截危险的命令拼接、后台执行、命令替换与写盘重定向
  if (policy.blockShellChaining && /[;&|`]|(\$\()|>>?/.test(cmdLine)) {
    return {
      allowed: false,
      bin,
      rule: 'SHELL_CHAINING_BLOCKED',
      reason: `访问控制拦截：参数包含非法的命令拼接、替换或重定向符号 -> "${cmdLine}"`,
    };
  }

  // 第 2 关：检查工具/命令本身是否被允许执行
  const cmdRule = policy.commandRules?.[bin];
  const mode = policy.mode || 'whitelist';

  if (mode === 'blacklist') {
    const blacklist = new Set(policy.blockedCommands || DEFAULT_ACCESS_POLICY.blockedCommands);
    if (blacklist.has(bin) || cmdRule?.allowed === false) {
      return {
        allowed: false,
        bin,
        rule: 'COMMAND_IN_BLACKLIST',
        reason: `访问控制拦截：命令 "${bin}" 已被禁止执行`,
      };
    }
  } else {
    if (!cmdRule || !cmdRule.allowed) {
      const allowedList = Object.entries(policy.commandRules || {})
        .filter(([, r]) => r.allowed)
        .map(([k]) => k);
      return {
        allowed: false,
        bin,
        rule: 'COMMAND_NOT_IN_WHITELIST',
        reason: `访问控制拦截：命令 "${bin}" 不在允许执行的工具白名单中（当前允许: ${allowedList.join(', ')}）`,
      };
    }
  }

  // 第 3 关：敏感系统路径与防自篡改（防止 AI 偷偷修改配置文件或调用控制接口给自己提权）
  for (const protectedItem of DEFAULT_ACCESS_POLICY.protectedConfigPaths) {
    if (cmdLine.includes(protectedItem)) {
      return {
        allowed: false,
        bin,
        rule: 'CONFIG_TAMPER_BLOCKED',
        reason: `访问控制防篡改拦截：严禁智能体访问或修改访问控制插件配置与管理接口 "${protectedItem}"`,
      };
    }
  }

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

  // 第 4 关：按工具独立判断——是否开启了该工具的参数白名单检查（argWhitelistEnabled）
  // 如果未开启（argWhitelistEnabled: false），则不对该工具后面的参数做白名单限制！
  if (cmdRule && cmdRule.argWhitelistEnabled) {
    const argCheck = checkCommandArgWhitelist(bin, tokens, rawArgs, cmdRule.allowedArgs);
    if (!argCheck.allowed) {
      return {
        allowed: false,
        bin,
        rule: argCheck.rule,
        reason: argCheck.reason,
      };
    }
    return {
      allowed: true,
      bin,
      rule: argCheck.rule,
      reason: argCheck.reason,
    };
  }

  return {
    allowed: true,
    bin,
    rule: 'WHITELIST_PASS',
    reason: `访问控制校验通过：命令 "${bin}" 允许执行（该命令未开启参数白名单限制，参数直接放行）`,
  };
}

/**
 * 将 UI/接口提交的策略补丁合并进当前策略后重新归一化。
 * commandRules 逐条深合并（只覆盖补丁中出现的命令），其余字段由 patch 覆盖。
 */
export function mergeAccessPolicy(current, patch = {}) {
  return normalizeAccessPolicy({
    ...current,
    ...patch,
    commandRules: { ...(current?.commandRules || {}), ...(patch.commandRules || {}) },
  });
}

/** 统一的 JSON 响应输出 */
export function sendJson(res, data, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}

/** 读取并解析请求体（限制体积，空体返回空对象） */
async function readJson(req, maxBytes = 256 * 1024) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > maxBytes) throw new Error('Request body too large');
  }
  return body ? JSON.parse(body) : {};
}

/** 控制台接口读取请求体（上限 512KB，兼容较大的策略补丁） */
export const readJsonBody = (req) => readJson(req, 512 * 1024);

export function apply(ctx, config = {}) {
  const runtime = (globalThis.__AEGIS_RUNTIME__ ??= {});
  // 先经 Harness 原生 Config 校验并补齐类型，再归一化为运行期策略
  runtime.accessPolicy = normalizeAccessPolicy(Config(config ?? {}));
  runtime.accessAuditLog ??= [];
  runtime.evaluateCommandAccess = (cmd) => evaluateCommandAccess(cmd, runtime.accessPolicy);
  runtime.normalizeAccessPolicy = normalizeAccessPolicy;
  runtime.mergeAccessPolicy = mergeAccessPolicy;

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
    // 0. 策略总开关关闭时立即放行（插件的启用/禁用完全由 Harness 原生 Bundle 管理）
    if (!runtime.accessPolicy?.enabled) return undefined;

    const role = runtime.agentRoles?.get(exec.agent?.id) || 'lead';
    const args = exec.arguments || {};
    const policy = runtime.accessPolicy;

    // 统一的拦截出口：先记录审计，再返回模型可见的拒绝原因
    const deny = (tool, command, bin, rule, reason) => {
      recordAudit({ role, tool, command, bin, decision: 'DENY', rule, reason });
      return `AEGIS_ACCESS_DENIED [${rule}]: ${reason}`;
    };

    // 1. 命令执行工具（bash）与网页抓取工具（web_fetch）：
    //    命令级白名单 + 按命令独立开关的参数白名单，统一交由 evaluateCommandAccess 判定
    const commandSources = {
      bash: () => {
        const cmdLine = String(args.command ?? '');
        return { cmdLine, tool: 'bash', bin: null };
      },
      web_fetch: () => {
        if (!args.url) return null;
        // 若策略中没有 web_fetch 规则则回退到 curl 的规则
        const toolKey = policy.commandRules?.web_fetch ? 'web_fetch' : 'curl';
        return { cmdLine: `${toolKey} ${args.url}`, tool: 'web_fetch', bin: 'web_fetch' };
      },
    };
    const commandSource = commandSources[exec.name]?.();
    if (commandSource) {
      const verdict = evaluateCommandAccess(commandSource.cmdLine, policy);
      recordAudit({
        role,
        tool: commandSource.tool,
        command: commandSource.cmdLine,
        bin: commandSource.bin ?? verdict.bin,
        decision: verdict.allowed ? 'ALLOW' : 'DENY',
        rule: verdict.rule,
        reason: verdict.reason,
      });
      if (!verdict.allowed) return `AEGIS_ACCESS_DENIED [${verdict.rule}]: ${verdict.reason}`;
    }

    // 2. 文件读取工具（read）：按 read（或回退至 cat）规则检查敏感路径与可选的文件路径白名单
    //    仅在被拦截时记审计，避免正常读取刷屏
    if (exec.name === 'read' && args.file_path) {
      const filePath = String(args.file_path);
      const toolKey = policy.commandRules?.read ? 'read' : 'cat';
      const verdict = evaluateCommandAccess(`${toolKey} ${filePath}`, policy);
      if (!verdict.allowed) {
        return deny('read', `read ${filePath}`, 'read', verdict.rule, verdict.reason);
      }
    }

    // 3. 文件写入/编辑工具（write / edit）：禁止触碰受保护的配置与插件源码（防 AI 自篡改）
    if ((exec.name === 'write' || exec.name === 'edit') && args.file_path) {
      const filePath = String(args.file_path);
      const protectedItem = [...DEFAULT_ACCESS_POLICY.protectedConfigPaths, ...(policy.forbiddenPaths || [])].find(
        (item) => filePath.includes(item)
      );
      if (protectedItem) {
        const reason = `访问控制防篡改拦截：严禁智能体通过 ${exec.name} 工具修改受保护的配置文件或插件源码 "${protectedItem}"`;
        return deny(exec.name, `${exec.name} ${filePath}`, exec.name, 'CONFIG_TAMPER_BLOCKED', reason);
      }
    }

    // 4. 插件管理工具：严禁 AI 自行禁用或卸载安全插件
    if (exec.name === 'plugin_manager') {
      const reason = '访问控制防篡改拦截：严禁智能体自行调用 plugin_manager 禁用或卸载安全插件';
      return deny('plugin_manager', `plugin_manager ${JSON.stringify(args)}`, 'plugin_manager', 'CONFIG_TAMPER_BLOCKED', reason);
    }

    return undefined;
  });

  // 4. 自带独立 Web/Desktop GUI 后端接口（当运行在 Web 或 Desktop 模式且存在 webServer 服务时自动挂载）
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.webServer.register({
      kind: 'prefix',
      path: '/aegis-acl-api',
      handler: async (req, res) => {
        try {
          const parsedUrl = new URL(req.url ?? '/aegis-acl-api/state', 'http://127.0.0.1');
          const subPath = parsedUrl.pathname.replace(/^\/aegis-acl-api/, '') || '/state';

          if (req.method === 'GET' && subPath === '/state') {
            return sendJson(res, {
              ok: true,
              accessPolicy: runtime.accessPolicy,
              accessAuditLog: runtime.accessAuditLog || [],
            });
          }

          if (req.method === 'POST' && subPath === '/action') {
            const body = await readJson(req);
            const action = body.action;

            if (action === 'update_policy') {
              const patch = body.policy || {};
              runtime.accessPolicy = mergeAccessPolicy(runtime.accessPolicy, patch);
              return sendJson(res, { ok: true, accessPolicy: runtime.accessPolicy });
            }

            if (action === 'test_command') {
              const cmd = String(body.command ?? '');
              const verdict = evaluateCommandAccess(cmd, runtime.accessPolicy);
              const row = recordAudit({
                role: 'ui-tester',
                taskId: 'ACL-UI',
                tool: 'bash',
                command: cmd,
                bin: verdict.bin,
                decision: verdict.allowed ? 'ALLOW' : 'DENY',
                rule: verdict.rule,
                reason: verdict.reason,
              });
              return sendJson(res, { ok: true, verdict, auditRecord: row });
            }

            if (action === 'clear_audit') {
              runtime.accessAuditLog = [];
              return sendJson(res, { ok: true });
            }

            return sendJson(res, { ok: false, message: `Unknown action: ${action}` }, 400);
          }

          return sendJson(res, { ok: false, message: 'Not Found' }, 404);
        } catch (err) {
          return sendJson(res, { ok: false, message: err.message }, 500);
        }
      },
    });
  });
}
