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
import { startAuthorizedLabFixture } from '../../src/core/lab-fixture.mjs';
import { DEFAULT_ACCESS_POLICY } from '../aegis-access-control/index.mjs';

import { TOOL_DEFINITIONS, createToolHandlers } from './tools/index.mjs';
import { createRuntimeActions } from './workflow.mjs';
import { ROLE_ALLOWED_TOOLS, loadPrompt, getRolePrompt } from './roles.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AEGIS_ROOT = path.resolve(__dirname, '../..');
const DEFAULT_INSPECT_PATH = '/api/orders/2001';

export const name = 'aegis-gates';
export const inject = ['tools', 'agents', 'skills'];

export function apply(ctx) {
  installFetchGuard();

  const runtime = (globalThis.__AEGIS_RUNTIME__ ??= {});
  initRuntimeSyncState(ctx, runtime);

  // 1. 注册技能与 7 个安全取证/门禁工具
  installSkillsAndTools(ctx, runtime);

  // 2. 角色权限隔离、主智能体引导与准出验收门禁
  installRoleGuards(ctx, runtime);

  // 3. 监听会话事件：自动统计 DeepSeek API Token 用量与最新回复
  installSessionTelemetry(ctx, runtime);

  // 4. 挂载控制台交互 Actions
  runtime.actions = createRuntimeActions(ctx, runtime, { AEGIS_ROOT, DEFAULT_INSPECT_PATH });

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
  runtime.acceptedTaskIds ??= new Set();
  runtime.accessPolicy ??= { ...DEFAULT_ACCESS_POLICY };
  runtime.accessAuditLog ??= [];

  if (!runtime.store) {
    runtime.store = new AegisStateStore({ rootDir: AEGIS_ROOT });
  }
}

async function initAsyncBackground(ctx, runtime) {
  try {
    if (!runtime.fixture) {
      runtime.fixture = await startAuthorizedLabFixture(runtime.store.runDir);
      runtime.store.setScope({
        rawInput: `授权本地靶场 ${runtime.fixture.targetUrl}`,
        targetUrl: runtime.fixture.targetUrl,
        logsPath: runtime.fixture.logsPath,
        authorized: true,
      });
    }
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

  safeRegister('skill:aegis-log-review', () => {
    const skillPath = path.join(AEGIS_ROOT, '.dsh/skills/aegis-log-review/SKILL.md');
    const content = fs.existsSync(skillPath)
      ? fs.readFileSync(skillPath, 'utf8').replace(/^---[\s\S]*?---\s*/, '')
      : '区分访问尝试与已证实沦陷，保留时间戳并引用 E# 证据编号。';
    return ctx.skills.register({
      name: 'aegis-log-review',
      description: '基于证据黑板的入侵日志审计规范',
      content,
      source: 'runtime',
    });
  });

  const handlers = createToolHandlers(runtime, { AEGIS_ROOT, DEFAULT_INSPECT_PATH });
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
      agent.ctx.systemPrompt.section({
        name: 'aegis-autonomous-lead',
        order: 5,
        complete: true,
        interpolate: false,
        text: loadPrompt('lead.md', '你是 Aegis 多阶段安全取证主控智能体 (Lead)。'),
      });
      return;
    }
    const parent = parentId ? ctx.agents.get(parentId) : undefined;
    const role = parent && ctx.agentTeams ? ctx.agentTeams.listMembers(parent).find((m) => m.id === agent.id)?.name : undefined;
    if (!role || !ROLE_ALLOWED_TOOLS[role]) return;

    runtime.agentRoles.set(agent.id, role);
    agent.ctx.systemPrompt.section({
      name: 'aegis-role',
      order: 0,
      complete: true,
      interpolate: false,
      text: `${getRolePrompt(role)}\n当前为已授权本地安全靶场，请直接调用工具取证，不要发送多余问候。`,
    });

    const allowed = ROLE_ALLOWED_TOOLS[role];
    const globalNames = new Set(ctx.tools.schemas().map((t) => t.name));
    agent.ctx.tools.restrict({ allow: allowed.filter((n) => globalNames.has(n)) });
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

function installSessionTelemetry(ctx, runtime) {
  runtime.assistantReplies = new Map();
  ctx.on('session/event', (session, e) => {
    if (e.type === 'assistant/message') {
      const text = (e.data.message.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
      if (text) runtime.assistantReplies.set(session.id, text);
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
