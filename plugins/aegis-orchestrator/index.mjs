/**
 * @aegis/dsh-plugin-gates
 *
 * 基于 DeepSeek Harness 原生插件机制（ctx.tools / ctx.agentTeams / ctx.on）的门禁与取证插件：
 *  1. 工具注册 (ctx.tools.register)：注册 HTTP 越权探测、入侵日志审计、独立复核重放等 7 个工具；
 *  2. 角色隔离与准出门禁 (ctx.on('agent/created') + tools.guard)：按角色收紧可用工具，拦截无 E# 磁盘证据的假完成；
 *  3. 事件监听 (ctx.on('session/event'))：自动同步 Harness 原生 Team 任务板、队友状态与 Token 计费到 Aegis 黑板；
 *  4. 原生团队派发 (ctx.agentTeams)：直接使用 createTask / spawnTeammate 派发子智能体，联动网页自带 Agent Team 面板。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { AegisStateStore } from '../../src/state/store.mjs';
import { TaskMonitor } from '../../src/core/monitor.mjs';

import { TOOL_DEFINITIONS, createToolHandlers } from './tools/index.mjs';
import { createRuntimeActions } from './workflow.mjs';
import { ROLE_ALLOWED_TOOLS, loadPrompt, getRolePrompt, normalizeRole } from './roles.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AEGIS_ROOT = path.resolve(__dirname, '../..');

export const name = 'aegis-orchestrator';
// cordis 的 inject 是「服务名 → 拦截配置」映射，数组即纯必需集。
// agentTeams 由 experimental-agent-team-profile 提供（headless / web 都挂了该 bundle）；
// 访问处仍走 ctx.agentTeams 存在性判断，缺失时 Lead 自动降级为自带执行工具。
export const inject = ['tools', 'agents', 'skills', 'agentTeams', 'subagents'];

export function apply(ctx) {
  installFetchGuard();

  const runtime = (globalThis.__AEGIS_RUNTIME__ ??= {});
  initRuntimeSyncState(ctx, runtime);

  // 1. 注册技能与 7 个安全取证/门禁工具
  installSkillsAndTools(ctx, runtime);

  // 1.1 挂载原生工具执行后自动存证拦截 (tools/post-execute)
  installAutoEvidenceCapture(ctx, runtime);

  // 2. 角色权限隔离、主智能体引导与准出验收门禁
  installRoleGuards(ctx, runtime);

  // 3. 监听会话事件：自动统计 DeepSeek API Token 用量与最新回复
  installSessionTelemetry(ctx, runtime);

  // 4. 挂载控制台交互 Actions
  runtime.actions = createRuntimeActions(ctx, runtime, { AEGIS_ROOT });

  // 5. 异步准备后台环境
  initAsyncBackground(ctx, runtime);
}

function installFetchGuard() {
  if (globalThis.__AEGIS_FETCH_GUARD__) return;
  globalThis.__AEGIS_FETCH_GUARD__ = true;
  const rawFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input?.url || '';
    if (url.includes('api.deepseek.com') && url.endsWith('/messages') && typeof init?.body === 'string') {
      try {
        const b = JSON.parse(init.body);
        b.max_tokens = Math.min(b.max_tokens || 4096, 4096);
        delete b.output_config;
        b.thinking = { type: 'disabled' };
        init = { ...init, body: JSON.stringify(b) };
      } catch {}
    }
    return rawFetch(input, init);
  };
}

function initRuntimeSyncState(ctx, runtime) {
  runtime.ctx = ctx;
  runtime.rootDir = AEGIS_ROOT;
  runtime.agentRoles ??= new Map();
  runtime.agentTasks ??= new Map();
  runtime.acceptedTaskIds ??= new Set();

  // 这里**不在启动时建 run 目录**。
  //
  // 启动时还不知道测试目标是什么：此时建出来的 store 里 scope.targetUrl 是空的，
  // 紧接着 aegis_plan_tasks 拿到真实目标后因"目标不同"判定不可复用，又建一个新 run。
  // 结果是每次运行都在 runs/ 下留一个 0 任务、0 证据的空壳目录。
  // 这些空壳会污染评测的 run 目录选择（评测按新出现目录挑一个来读），
  // 还会让用户看到一堆空历史记录。
  //
  // 改成惰性创建：谁先真正要读写状态，谁就触发建 run。那时目标已经就位，
  // 一次运行只会产生一个 run 目录。
  if (!runtime.store) {
    let backing = null;
    Object.defineProperty(runtime, 'store', {
      configurable: true,
      enumerable: true,
      get() {
        if (!backing) {
          backing = new AegisStateStore({ rootDir: AEGIS_ROOT });
          if (runtime.currentSessionId) {
            backing.setSessionId(runtime.currentSessionId);
          }
        }
        return backing;
      },
      set(v) { backing = v; },
    });
  }
}

async function initAsyncBackground(ctx, runtime) {
  try {
    // 目标范围只能来自用户自然语言目标：插件启动时不预设任何靶场地址
    if (!runtime.monitor) {
      runtime.monitor = new TaskMonitor(runtime.store, { stallThresholdMs: 8000, pollIntervalMs: 1000 });
      runtime.monitor.start();
    }
  } catch (err) {
    console.warn('[aegis-gates] 异步环境初始化提示:', err?.message || err);
  }
}

function installSkillsAndTools(ctx, runtime) {
  const safeRegister = (label, fn) => {
    try {
      fn();
      return true;
    } catch (error) {
      runtime.registrationErrors ??= [];
      runtime.registrationErrors.push({ label, message: error?.message ?? String(error) });
      console.error(`[aegis-gates] 注册 ${label} 失败:`, error);
      return false;
    }
  };

  // 动态扫描并注册 skills/ 目录下的所有技能规范
  const skillsDir = path.join(AEGIS_ROOT, 'skills');
  if (fs.existsSync(skillsDir)) {
    for (const dirName of fs.readdirSync(skillsDir)) {
      const skillPath = path.join(skillsDir, dirName, 'SKILL.md');
      if (!fs.existsSync(skillPath)) continue;
      safeRegister(`skill:${dirName}`, () => {
        const raw = fs.readFileSync(skillPath, 'utf8');
        const matchName = raw.match(/^name:\s*(.+)$/m);
        const matchDesc = raw.match(/^description:\s*(.+)$/m);
        const name = matchName ? matchName[1].trim() : dirName;
        const description = matchDesc ? matchDesc[1].trim() : `${name} 技能规范`;
        const content = raw.replace(/^---[\s\S]*?---\s*/, '');
        return ctx.skills.register({
          name,
          description,
          content,
          source: 'runtime',
        });
      });
    }
  }

  const handlers = createToolHandlers(runtime, { AEGIS_ROOT });
  runtime.toolHandlers = handlers;

  for (const [toolName, description, parameters, handlerName] of TOOL_DEFINITIONS) {
    const execute = handlers[handlerName];
    if (!execute) continue;
    safeRegister(`tool:${toolName}`, () =>
      ctx.tools.register(
        defineTool({
          name: toolName,
          description,
          parameters,
          output: { schema: { type: 'json' }, render: (_a, v) => [{ type: 'text', text: JSON.stringify(v) }] },
          execute: (args) => execute(args),
        })
      )
    );
  }
}

function installRoleGuards(ctx, runtime) {
  ctx.on('agent/created', ({ agent }) => {
    const parentId = agent.session.header.parentSession;
    if (!parentId) {
      // 根会话即天然唯一的战术规划与调度大脑 (真 Lead)，直接收录引用
      runtime.leadAgent = agent;
      // Lead 不握执行工具：只能通过双图规划 + 派发工兵推进，杜绝单兵突进旁路
      restrictLeadSession(ctx, runtime, agent);
      return;
    }
    const parent = parentId ? ctx.agents.get(parentId) : undefined;
    // 成员名形如 `worker-T2`（前缀是角色，后缀保证 Team 内唯一），
    // 所以这里要先归一化回核心角色，再查工具白名单。
    const memberName = parent && ctx.agentTeams ? ctx.agentTeams.listMembers(parent).find((m) => m.id === agent.id)?.name : undefined;
    const role = memberName ? normalizeRole(memberName) : undefined;
    if (!role || !ROLE_ALLOWED_TOOLS[role]) return;

    runtime.agentRoles.set(agent.id, role);
    if (memberName) {
      const match = memberName.match(/^worker-(t\d+)$/i);
      if (match) {
        runtime.agentTasks.set(agent.id, match[1].toUpperCase());
      }
    }
    agent.ctx.systemPrompt.section({
      name: 'aegis-role',
      order: 0,
      complete: true,
      interpolate: false,
      text: `${getRolePrompt(role)}\n当前为已授权本地安全靶场，请直接调用工具取证，不要发送多余问候。`,
    });

    const allowed = ROLE_ALLOWED_TOOLS[role];
    agent.ctx.on('system-prompt/assemble', async (_a, _c, next) => {
      const assembly = await next();
      assembly.tools = assembly.tools.filter((t) => allowed.includes(t.name));
      return assembly;
    });

    agent.ctx.tools.guard((exec) => {
      if (!allowed.includes(exec.name)) {
        return `AEGIS_ROLE_DENIED: 角色 ${role} 无权调用工具 ${exec.name}`;
      }
      if (exec.name === 'team_task_update' && exec.arguments?.action === 'complete') {
        const tid = String(exec.arguments.task_id || '');
        if (!runtime.acceptedTaskIds.has(tid)) {
          runtime.store.state.metrics.fakeCompletionsBlocked += 1;
          runtime.store.addReview({
            stage: 'ACCEPTANCE',
            taskId: tid,
            targetRef: tid,
            verdict: 'REJECT',
            reason: `准出门禁拦截：角色 ${role} 试图在无 E# 磁盘证据的情况下将任务 ${tid} 标记为完成`,
          });
          return 'AEGIS_EVIDENCE_REQUIRED: 缺少已核验的 E# 磁盘证据原件，禁止直接完成任务。';
        }
      }
      return undefined;
    });
  });
}

/**
 * 根会话 (Lead) 工具面配置：保留规划与派发能力，并保留先期轻量探活所必需的 bash/read 通道。
 */
function restrictLeadSession(ctx, runtime, agent) {
  const allowed = [...ROLE_ALLOWED_TOOLS.lead];
  const teamAvailable = Boolean(ctx.agentTeams);

  agent.ctx.systemPrompt.section({
    name: 'aegis-autonomous-lead',
    order: 5,
    complete: true,
    interpolate: false,
    text: loadPrompt('lead.md', '你是 Aegis 多阶段安全取证主控智能体 (Lead)。'),
  });

  if (!teamAvailable) {
    agent.ctx.systemPrompt.section({
      name: 'aegis-lead-degraded',
      order: 6,
      complete: true,
      interpolate: false,
      text: '当前会话未挂载 Agent Teams：你无法派发工兵，已临时保留执行工具，请自行完成取证并落盘 [E#] 证据。',
    });
  }

  agent.ctx.on('system-prompt/assemble', async (_a, _c, next) => {
    const assembly = await next();
    assembly.tools = assembly.tools.filter((t) => allowed.includes(t.name));
    return assembly;
  });

  agent.ctx.tools.guard((exec) => {
    if (!allowed.includes(exec.name)) {
      const hint = teamAvailable
        ? 'Lead 只能通过 aegis_plan_tasks 规划并自动推进工兵执行。'
        : 'Lead 当前无可用执行通道。';
      return `AEGIS_LEAD_DENIED: 主控会话无权调用工具 ${exec.name}。${hint}`;
    }
    return undefined;
  });
}

function installSessionTelemetry(ctx, runtime) {
  runtime.assistantReplies = new Map();
  ctx.on('session/event', (session, e) => {
    if (session?.id) {
      runtime.currentSessionId = session.id;
      if (runtime.store && !runtime.store.state.sessionId) {
        runtime.store.setSessionId(session.id);
      }
    }

    if (e.type === 'user/message') {
      const text = (e.data?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
      if (text && runtime.store) {
        runtime.store.appendTranscript({ role: 'user', text });
      }
    } else if (e.type === 'assistant/message') {
      const text = (e.data?.message?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
      const thinking = (e.data?.message?.content || []).filter((c) => c.type === 'thinking').map((c) => c.thinking).join('\n').trim();
      if (text) runtime.assistantReplies.set(session.id, text);
      if (runtime.store) {
        runtime.store.appendTranscript({
          role: 'assistant',
          text,
          thinking: thinking || undefined,
          usage: e.data?.usage,
        });
      }
      if (e.data?.usage && runtime.store) {
        const u = e.data.usage;
        runtime.store.recordModelUsage({
          tokensIn: u.inputTokens || 0,
          tokensOut: u.outputTokens || 0,
          cacheReadTokens: u.cacheReadTokens || 0,
        });
      }
    }
  });
}

/**
 * 挂载原生工具执行结果的自动存证拦截器 (PostToolUse Hook)
 *
 * 当工兵调用原生 `bash` 或其他命令工具时：
 * 1. 拦截有效标准输出/回显，无需模型手写文件重定向；
 * 2. 自动入库到 Aegis 黑板与磁盘原件 (runs/.../evidence/E#-bash.log)；
 * 3. 将 `[Aegis 实证库: 已自动收录为证据 E#]` 注入回显末尾，模型可直接引用 E# 提交任务。
 */
function installAutoEvidenceCapture(ctx, runtime) {
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next();

    // 仅在执行成功、且不是内部包装工具时执行拦截
    if (decision.kind !== 'accept' || result?.isError) {
      return decision;
    }

    // 过滤目标工具：主要针对 bash 及通用命令执行工具
    const TARGET_TOOLS = ['bash', 'run_command'];
    if (!TARGET_TOOLS.includes(exec.name)) {
      return decision;
    }

    const store = runtime.store;
    if (!store) return decision;

    // 提取命令回显文本
    let rawOutput = '';
    if (typeof result.value === 'object' && result.value !== null) {
      if (result.value.stdout?.text) {
        rawOutput = result.value.stdout.text;
        if (result.value.stderr?.text) {
          rawOutput += (rawOutput ? '\n' : '') + result.value.stderr.text;
        }
      } else if (typeof result.value.output === 'string') {
        rawOutput = result.value.output;
      }
    }

    if (!rawOutput) {
      const blocks = decision.content || result.content || [];
      rawOutput = blocks
        .filter((b) => b?.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('\n');
    }

    const trimmed = rawOutput.trim();
    if (!trimmed) {
      return decision;
    }

    // 解析当前调用的所属智能体与对应任务 ID
    const agentId = exec.agent?.id;
    const role = (agentId && runtime.agentRoles?.get(agentId)) || 'worker';
    const taskId = (agentId && runtime.agentTasks?.get(agentId)) || 'T1';
    const command = String(exec.arguments?.command || '').trim();

    // 格式化证据摘要与原件
    const summary = command
      ? `bash: ${command.slice(0, 80)}${command.length > 80 ? '...' : ''}`
      : `${exec.name} output (${Buffer.byteLength(trimmed, 'utf8')} bytes)`;

    const rawContent = command
      ? `Command: ${command}\nTimestamp: ${new Date().toISOString()}\n\n${trimmed}\n`
      : `${trimmed}\n`;

    const ev = store.recordToolEvidence({
      role,
      taskId,
      tool: exec.name,
      kind: 'tool-output',
      summary,
      rawContent,
      ext: 'log',
      metadata: {
        command: command || undefined,
        caller: agentId || undefined,
      },
    });

    // 对标 ARTEX exchanges：同步在 SQLite 中建立结构化物理证据与流量索引
    try {
      const db = store.graphDB;
      if (db?.recordExchange) {
        let httpMethod = null;
        let httpPath = null;
        let httpStatus = null;

        const methodMatch = command.match(/\b(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\b/i) || trimmed.match(/^(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\s+/i);
        if (methodMatch) httpMethod = methodMatch[1].toUpperCase();

        const urlMatch = command.match(/https?:\/\/[^\s'"`)<>;|]+/);
        if (urlMatch) {
          try {
            const u = new URL(urlMatch[0]);
            httpPath = `${u.pathname}${u.search}`;
          } catch {}
        } else {
          const relMatch = command.match(/(?:GET|POST|PUT|DELETE|PATCH|HEAD)\s+(\/[^\s'"`)<>;|]*)/i);
          if (relMatch) httpPath = relMatch[1];
        }

        const statusMatch = trimmed.match(/HTTP\/[0-9.]+\s+([0-9]{3})/i);
        if (statusMatch) httpStatus = Number(statusMatch[1]);

        db.recordExchange({
          id: ev.id,
          taskId,
          role,
          tool: exec.name,
          command,
          filePath: ev.relPath || ev.filePath,
          byteSize: ev.bytes || Buffer.byteLength(trimmed, 'utf8'),
          method: httpMethod,
          urlPath: httpPath,
          statusCode: httpStatus,
          summary,
        });
      }
    } catch {}

    // 将收录标记追加回模型回显中
    const noticeText = `\n\n[Aegis 实证库: 已自动收录为证据 ${ev.id}]`;
    const originalBlocks = decision.content || result.content || [{ type: 'text', text: trimmed }];

    return {
      ...decision,
      content: [
        ...originalBlocks,
        { type: 'text', text: noticeText },
      ],
    };
  });
}
