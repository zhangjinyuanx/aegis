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
}

function initRuntimeSyncState(ctx, runtime) {
  runtime.ctx = ctx;
  runtime.rootDir = AEGIS_ROOT;
  runtime.store ??= null; // 纯只读初始值：未收到 Root 首轮用户消息前恒为 null，绝不隐式建库
  runtime.runsBySession ??= new Map();
  runtime.sessionToRoot ??= new Map();
  runtime.agentRoles ??= new Map();
  runtime.agentTasks ??= new Map();
  runtime.acceptedTaskIds ??= new Set();

  runtime.ensureRunForSession = (sessionId, { forceNew = false } = {}) => {
    if (!forceNew && sessionId && runtime.runsBySession.has(sessionId)) {
      return runtime.runsBySession.get(sessionId);
    }
    const store = new AegisStateStore({ rootDir: AEGIS_ROOT });
    if (sessionId) {
      store.setSessionId(sessionId);
      runtime.runsBySession.set(sessionId, store);
      runtime.sessionToRoot.set(sessionId, sessionId);
    }
    runtime.store = store;
    if (runtime.agentTeams) {
      runtime.agentTeams.harnessTasks = new Map();
    }
    return store;
  };

  runtime.getRunStore = (agentOrSession) => {
    const sid = agentOrSession?.session?.id || (agentOrSession?.header ? agentOrSession.id : (typeof agentOrSession === 'string' ? agentOrSession : null));
    if (!sid) return null;
    const parentSid = agentOrSession?.session?.header?.parentSession || agentOrSession?.header?.parentSession;
    const rootSid = runtime.sessionToRoot.get(sid) || (parentSid && runtime.sessionToRoot.get(parentSid)) || parentSid || sid;
    return runtime.runsBySession.get(rootSid) || null;
  };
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
          execute: (args, exec) => execute(args, exec),
        })
      )
    );
  }
}

function installRoleGuards(ctx, runtime) {
  ctx.on('agent/created', ({ agent }) => {
    const sid = agent.session?.id;
    const parentId = agent.session.header.parentSession;
    if (sid) {
      const rootSid = parentId ? (runtime.sessionToRoot.get(parentId) || parentId) : sid;
      runtime.sessionToRoot.set(sid, rootSid);
    }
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
      const match = memberName.match(/^worker-(.+)$/i);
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
          const guardStore = runtime.getRunStore(agent);
          if (guardStore) {
            guardStore.incrementMetric?.('fakeCompletionsBlocked');
            guardStore.addReview({
              stage: 'ACCEPTANCE',
              taskId: tid,
              targetRef: tid,
              verdict: 'REJECT',
              reason: `准出门禁拦截：角色 ${role} 试图在无 E# 磁盘证据的情况下将任务 ${tid} 标记为完成`,
            });
          }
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

  agent.ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next();
    if (decision.kind === 'reject' || payload?.signal?.aborted) return decision;

    const incoming = payload?.messages || decision.messages || [];
    const hasUserPrompt = incoming.some((m) => m?.source?.kind === 'user');
    if (hasUserPrompt && !runtime.getRunStore(agent) && agent.session?.id) {
      runtime.ensureRunForSession(agent.session.id);
    }
    return decision;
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
    const sid = session?.id;
    const isRoot = !session?.header?.parentSession;
    if (sid && isRoot) {
      runtime.currentSessionId = sid;
    }

    const store = runtime.getRunStore(session);
    if (!store) return;

    if (sid && isRoot && !store.state.sessionId) {
      store.setSessionId(sid);
    }

    if (e.type === 'user/message') {
      const text = (e.data?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
      if (text) {
        store.appendTranscript({ role: 'user', sessionId: sid || null, text });
      }
    } else if (e.type === 'assistant/message') {
      const text = (e.data?.message?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
      const thinking = (e.data?.message?.content || []).filter((c) => c.type === 'thinking').map((c) => c.thinking).join('\n').trim();
      if (text && sid) runtime.assistantReplies.set(sid, text);
      store.appendTranscript({
        role: 'assistant',
        sessionId: sid || null,
        text,
        thinking: thinking || undefined,
        usage: e.data?.usage,
      });
      if (e.data?.usage) {
        const u = e.data.usage;
        store.recordModelUsage({
          tokensIn: u.inputTokens || 0,
          tokensOut: u.outputTokens || 0,
          cacheReadTokens: u.cacheReadTokens || 0,
        });
      }
    }
  });

  // 当主控 (Root Lead) 完成最后一轮汇总进入 idle 且无在跑工兵时，正式把 Run 收口为 COMPLETED 并刷新 report.md
  ctx.on('agent/status', ({ agent, status }) => {
    if (status !== 'idle' || runtime.workflowRunning) return;
    if (agent?.session?.header?.parentSession) return;
    if ((runtime.activeDispatches?.size || 0) > 0) return;
    const store = runtime.getRunStore(agent) || runtime.store;
    const sid = agent?.session?.id;
    runtime.actions?.settleRunIfComplete?.(store, {
      finalize: true,
      leadSummary: (sid && runtime.assistantReplies?.get(sid)) || '',
    });
  });
}

/**
 * 挂载原生工具执行结果的自动存证拦截器 (PostToolUse Hook)
 *
 * 当工兵调用原生 `bash` 或其他命令工具时：
 * 1. 拦截有效标准输出/回显，无需模型手写文件重定向；
 * 2. 先入 SQLite `exchanges` 存正文与索引，再同步镜像到 runs/.../evidence/E#-bash.log；
 * 3. 将 `[Aegis 实证库: 已自动收录为证据 E#]` 注入回显末尾，模型按编号直查即可。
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

    const store = runtime.getRunStore(exec.agent);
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
    const mappedTask = agentId && runtime.agentTasks?.get(agentId);
    const mappedRole = agentId && runtime.agentRoles?.get(agentId);
    const isRootLead = !mappedTask && (
      (agentId && runtime.leadAgent?.id === agentId) ||
      (exec.agent?.session?.header !== undefined && !exec.agent.session.header?.parentSession)
    );
    const role = isRootLead ? 'lead' : (mappedRole || 'worker');
    const taskId = isRootLead ? 'LEAD' : (mappedTask || 'T1');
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

    // 回显仅保留纯编号 E#（正文与路径已统一托管至 graph.db，避免长路径挤占上下文）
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
