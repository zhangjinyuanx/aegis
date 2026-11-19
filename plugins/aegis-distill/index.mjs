/**
 * @aegis/dsh-plugin-distill
 *
 * Aegis 独立自主学习与知识提炼插件（DeepSeek Harness 独立插件）
 *
 * 核心设计：
 * 1. 独立解耦：彻底脱离主流程与门禁插件，不影响主干任务流与取证；
 * 2. 真实驱动：彻底废除代码脱敏与正则硬抹除，直接读取真实交付物 report.md、state.json 与原始 evidence/；
 * 3. 演练结束自动触发：监听 store.completed 与 agent/status，在演练终审/任务全数核验完成后全自动触发；
 * 4. ExpeL 规则演进：依据实战 PoC、复现特征与成功判据，采用 ADD/AGREE/EDIT/REMOVE 状态机维护技能库 playbooks.md。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { distillRunKnowledge, promotePlaybook, getKnowledgeCatalog } from '../../src/core/distill.mjs';
import { SEALED_TASK_STATUS } from '../../src/state/db.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AEGIS_ROOT = path.resolve(__dirname, '../..');

export const name = 'aegis-distill';
export const inject = ['tools'];

export function apply(ctx) {
  const runtime = (globalThis.__AEGIS_RUNTIME__ ??= {});
  runtime.distilledRunIds ??= new Set();

  /**
   * 自动知识提炼触发器（带幂等防护，同一个 runId 仅提炼一次）
   */
  const triggerAutoDistill = async (targetStoreOrReason = 'auto', maybeReason = null) => {
    const isStoreObj = targetStoreOrReason && typeof targetStoreOrReason === 'object' && targetStoreOrReason.state;
    const store = isStoreObj ? targetStoreOrReason : runtime.store;
    const reason = isStoreObj ? (maybeReason || 'auto') : (targetStoreOrReason || 'auto');
    if (!store || !store.state) return null;
    const state = store.state;

    if (runtime.distilledRunIds.has(state.runId)) {
      return null;
    }

    const findings = state.blackboard?.findings || [];
    const hasVerified = findings.some(
      (f) => f.verifierEvidenceId || (f.evidenceIds && f.evidenceIds.length > 0)
    );
    if (!hasVerified) return null;

    const isCompleted =
      state.status === 'COMPLETED' ||
      (state.tasks?.length > 0 && state.tasks.every((t) => SEALED_TASK_STATUS.includes(t.status)));

    if (!isCompleted) return null;

    runtime.distilledRunIds.add(state.runId);
    console.log(`[aegis-distill] 演练已完成，自动触发知识提炼 (${reason}, runId: ${state.runId})...`);

    try {
      const res = distillRunKnowledge(store);
      if (res.ok) {
        console.log(`[aegis-distill] 成功提炼演练经验 -> ${res.relPath} (共 ${res.items?.length || 0} 项)`);
        
        // 自动按 ExpeL 状态机推进至对应技能知识库
        for (const item of res.items || []) {
          promotePlaybook({
            rootDir: store.rootDir,
            runId: state.runId,
            targetSkill: item.targetSkill || 'web-inspect',
            targetType: item.targetType || 'REFERENCE',
            decision: item.decision,
          });
        }
        console.log(`[aegis-distill] 已通过 ExpeL 状态机将实战经验自动沉淀至技能库 playbooks.md`);
      } else {
        console.warn(`[aegis-distill] 知识提炼跳过: ${res.reason}`);
      }
      return res;
    } catch (err) {
      console.error('[aegis-distill] 自动提炼异常:', err?.message || err);
      return null;
    }
  };

  runtime.autoDistill = triggerAutoDistill;

  // 1. 监听 Aegis 状态存储事件（闭包显式绑定到各自 store，避免多会话串台）
  const bindStoreListeners = (store) => {
    if (!store || store.__distillBound) return;
    store.__distillBound = true;
    store.on('completed', () => triggerAutoDistill(store, 'store:completed'));
    store.on('change', (st) => {
      if (st?.status === 'COMPLETED') {
        triggerAutoDistill(store, 'store:change-completed');
      }
    });
  };
  runtime.bindDistillStore = bindStoreListeners;

  if (runtime.store) {
    bindStoreListeners(runtime.store);
  }

  // 2. 监听 Harness Agent 状态变化（按 agent 反查其所属 store，不读取全局 runtime.store）
  ctx.on('agent/status', ({ agent, status }) => {
    if (status === 'idle') {
      const targetStore = runtime.getRunStore?.(agent) || runtime.store;
      if (targetStore) {
        bindStoreListeners(targetStore);
        triggerAutoDistill(targetStore, 'agent:idle');
      }
    }
  });

  // 3. 注册独立工具 aegis_distill_knowledge（支持 Agent 或用户按需手动调用）
  ctx.tools.register(
    defineTool({
      name: 'aegis_distill_knowledge',
      description: '读取本次演练真实报告与记录，提炼可复用的战术 Playbook 并依 ExpeL 规则状态机晋升至技能库（无假脱敏抹除）',
      parameters: {
        focusArea: { type: 'string', description: '重点归类领域（如 web-vulnerability、reconnaissance、log-forensics）' },
        targetSkill: { type: 'string', description: '目标沉淀技能名称（默认自动识别）' },
      },
      output: {
        schema: { type: 'json' },
        render: (_a, v) => [{ type: 'text', text: JSON.stringify(v) }],
      },
      execute: async (args = {}, exec = null) => {
        const store = runtime.getRunStore?.(exec) || runtime.store;
        if (!store) {
          return { ok: false, message: 'Aegis 状态黑板未就绪' };
        }
        try {
          const res = distillRunKnowledge(store, args);
          if (res.ok && res.items?.length > 0) {
            for (const item of res.items) {
              promotePlaybook({
                rootDir: store.rootDir,
                runId: store.state.runId,
                targetSkill: args.targetSkill || item.targetSkill || 'web-inspect',
                decision: item.decision,
              });
            }
          }
          return res;
        } catch (err) {
          return { ok: false, error: err.message };
        }
      },
    })
  );

  // 4. 可选注入 Web/Desktop GUI 接口
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.webServer.register({
      kind: 'prefix',
      path: '/aegis-distill-api',
      handler: async (req, res) => {
        try {
          const parsed = new URL(req.url ?? '/aegis-distill-api/catalog', 'http://127.0.0.1');
          if (req.method === 'GET') {
            const catalog = getKnowledgeCatalog(AEGIS_ROOT);
            res.writeHead(200, { 'content-type': 'application/json' });
            return res.end(JSON.stringify({ ok: true, catalog }));
          }
          if (req.method === 'POST') {
            const store = runtime.store;
            if (!store) {
              res.writeHead(400, { 'content-type': 'application/json' });
              return res.end(JSON.stringify({ ok: false, message: 'Store not initialized' }));
            }
            const result = await triggerAutoDistill('manual-web-api');
            res.writeHead(200, { 'content-type': 'application/json' });
            return res.end(JSON.stringify({ ok: true, result }));
          }
          res.writeHead(404);
          res.end('Not Found');
        } catch (e) {
          res.writeHead(500, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ ok: false, message: e.message }));
        }
      },
    });
  });
}
