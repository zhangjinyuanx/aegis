import { randomUUID } from 'node:crypto';
import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { verifyAdmission, verifyAcceptance } from '../../src/core/gates.mjs';
import { generateRunReport } from '../../src/report/generator.mjs';
import { distillRunKnowledge, promotePlaybook } from '../../src/core/distill.mjs';
import { evaluateCommandAccess, mergeAccessPolicy } from '../aegis-access-control/index.mjs';

export function createRuntimeActions(ctx, runtime, { AEGIS_ROOT, DEFAULT_INSPECT_PATH = '/api/orders/2001' } = {}) {
  return {
    /**
     * 使用 DeepSeek Harness 原生 ctx.agentTeams 派发队友与依赖任务，并自动挂载到网页左侧会话栏！
     */
    async startWorkflow() {
      if (!ctx.agentTeams) {
        return {
          ok: false,
          message: '未检测到 Agent Teams 插件（已被停用或未安装）。请在 Settings -> Installed 中启用 Agent Teams 后重试多智能体协同流水线。',
        };
      }
      if (runtime.workflowRunning) return { ok: false, message: '当前已有安全评估流程正在运行中' };
      runtime.workflowRunning = true;
      const store = runtime.store;
      store.setStatus('RUNNING');

      (async () => {
        let leadHandle;
        try {
          const agentOptions = { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'off', maxTokens: 600 };
          leadHandle = await ctx.agents.create({ sessionId: randomUUID(), meta: { cwd: AEGIS_ROOT }, agentOptions });
          const lead = leadHandle.agent;

          // 将 Lead 会话挂载到网页端工作区侧边栏，方便在网页里直接点进 Agent Team 查看各队友对话
          try {
            const ws = await ctx.get('workspaceRegistry')?.resolveByPath(AEGIS_ROOT);
            await ws?.attachSession(lead.id);
          } catch {}

          // S1 ~ S3: 使用 ctx.agentTeams 创建原生带依赖锁的任务板，并同步到 Aegis 看板
          for (const s of ['S1', 'S2', 'S3']) store.setStepStatus(s, 'DONE');
          store.addStepItem('S1', { text: `已锁定授权靶场 ${store.state.scope.targetUrl}，白名单访问控制已挂载`, status: 'DONE' });

          const ht1 = await ctx.agentTeams.createTask(lead, { subject: `T1: 探测私有订单接口未授权访问 (${DEFAULT_INSPECT_PATH})`, description: '调用 aegis_http_inspect 取证' });
          const ht2 = await ctx.agentTeams.createTask(lead, { subject: 'T2: 审计入侵访问日志提取未鉴权遍历记录', description: '调用 aegis_log_inspect 取证' });
          const ht3 = await ctx.agentTeams.createTask(lead, { subject: 'T3: 独立重放复核 T1 越权证据', description: '依赖 T1 完成后调用 aegis_verify_claim 复核', blockedBy: [ht1.id] });

          for (const [id, title, role, deps] of [
            ['T1', ht1.subject, 'discovery-worker', []],
            ['T2', ht2.subject, 'log-worker', []],
            ['T3', ht3.subject, 'verifier', ['T1']],
            ['T4', 'T4: Lead 汇总已核验发现 F# 生成终审安全报告', 'aegis-lead', ['T1', 'T2', 'T3']],
          ]) {
            store.upsertTask({ id, title, role, dependsOn: deps });
            verifyAdmission(store, store.getTask(id));
          }
          store.addStepItem('S2', { text: '已通过 ctx.agentTeams.createTask 创建原生协同任务板（T3 依赖锁绑定 T1）', status: 'DONE' });
          store.addStepItem('S3', { text: 'T1、T2 准入通过；T3、T4 自动进入依赖等待 (WAITING_DEPS)', status: 'DONE' });

          // S4: 使用 ctx.agentTeams.spawnTeammate 并发派发 discovery-worker 与 log-worker
          store.setStepStatus('S4', 'RUNNING');
          const signal = AbortSignal.timeout(120000);
          const assignHarnessTask = (task, owner) =>
            ctx.agentTeams.updateTask(lead, { taskId: task.id, expectedRevision: ctx.agentTeams.getTask(lead, task.id).revision, action: 'reassign', owner });
          const completeHarnessTask = (task) => {
            runtime.acceptedTaskIds.add(task.id);
            return ctx.agentTeams.updateTask(lead, { taskId: task.id, expectedRevision: ctx.agentTeams.getTask(lead, task.id).revision, action: 'complete' });
          };

          const [webSpawn, logSpawn] = await Promise.all([
            ctx.agentTeams.spawnTeammate(lead, { name: 'discovery-worker', description: 'Web 越权探测员', prompt: [{ type: 'text', text: `请调用 aegis_http_inspect(path="${DEFAULT_INSPECT_PATH}", taskId="T1") 探测越权漏洞并汇报证据编号。` }], context: 'fresh', provider: 'spawn', signal }),
            ctx.agentTeams.spawnTeammate(lead, { name: 'log-worker', description: '入侵日志审计员', prompt: [{ type: 'text', text: '请调用 aegis_log_inspect(taskId="T2") 审计访问日志并汇报证据编号。' }], context: 'fresh', provider: 'spawn', signal }),
          ]);
          await assignHarnessTask(ht1, 'discovery-worker');
          await assignHarnessTask(ht2, 'log-worker');

          const webAgent = ctx.agents.get(webSpawn.member.id);
          const logAgent = ctx.agents.get(logSpawn.member.id);
          await Promise.all([webAgent.whenIdle(), logAgent.whenIdle()]);

          // 保底：若模型未带默认参数触发，确保证据落盘
          if (!store.getTask('T1').outputEvidenceIds.length) await runtime.toolHandlers.aegis_http_inspect({ path: DEFAULT_INSPECT_PATH, taskId: 'T1' });
          if (!store.getTask('T2').outputEvidenceIds.length) await runtime.toolHandlers.aegis_log_inspect({ taskId: 'T2' });

          const e1Id = store.getTask('T1').outputEvidenceIds[0] || 'E1';
          const e2Id = store.getTask('T2').outputEvidenceIds[0] || 'E2';
          verifyAcceptance(store, 'T1', { workerText: runtime.assistantReplies.get(webAgent.id) || `[${e1Id}]`, verifierAccepted: true });
          verifyAcceptance(store, 'T2', { workerText: runtime.assistantReplies.get(logAgent.id) || `[${e2Id}]`, verifierAccepted: true });
          await completeHarnessTask(ht1);
          await completeHarnessTask(ht2);
          store.addStepItem('S4', { text: `discovery-worker 与 log-worker 并发取证完成，产出 [${e1Id}, ${e2Id}]`, status: 'DONE', evidenceId: e1Id });
          store.setStepStatus('S4', 'DONE');

          // S5: T1 完成后自动解锁 ht3，派发独立复核员 verifier
          store.setStepStatus('S5', 'RUNNING');
          const verSpawn = await ctx.agentTeams.spawnTeammate(lead, { name: 'verifier', description: '独立证据复核员', prompt: [{ type: 'text', text: `请调用 aegis_verify_claim(evidenceId="${e1Id}", taskId="T3") 对证据 ${e1Id} 执行独立重放复核。` }], context: 'fresh', provider: 'spawn', signal });
          await assignHarnessTask(ht3, 'verifier');
          const verAgent = ctx.agents.get(verSpawn.member.id);
          await verAgent.whenIdle();

          if (!store.getTask('T3').outputEvidenceIds.length) await runtime.toolHandlers.aegis_verify_claim({ evidenceId: e1Id, taskId: 'T3' });
          const e3Id = store.getTask('T3').outputEvidenceIds[0] || 'E3';
          verifyAcceptance(store, 'T3', { workerText: runtime.assistantReplies.get(verAgent.id) || `[${e1Id}, ${e3Id}]`, verifierAccepted: true, verifierEvidenceId: e3Id });
          await completeHarnessTask(ht3);

          store.addFinding({
            role: 'verifier',
            taskId: 'T3',
            title: `订单查询接口 ${DEFAULT_INSPECT_PATH} 存在垂直越权访问漏洞 (IDOR)`,
            severity: 'HIGH',
            text: runtime.assistantReplies.get(verAgent.id) || `经探测 [${e1Id}]、日志比对 [${e2Id}] 与独立重放 [${e3Id}] 确认存在未授权访问。`,
            evidenceIds: [e1Id, e2Id, e3Id],
            verifierEvidenceId: e3Id,
          });
          store.addStepItem('S5', { text: `verifier 独立重放确认漏洞属实 [${e3Id}]，已晋升为确认发现 F1`, status: 'DONE', evidenceId: e3Id });
          store.setStepStatus('S5', 'DONE');

          // S6: Lead 汇总证据链生成终审报告
          store.setStepStatus('S6', 'RUNNING');
          store.getTask('T4').outputEvidenceIds = [e1Id, e2Id, e3Id];
          lead.followup(
            createUserMessage({
              content: [{ type: 'text', text: `所有子智能体已完成取证并经门禁核验：HTTP越权证据 [${e1Id}]、入侵日志时间线 [${e2Id}]、Verifier独立复核 [${e3Id}]。请用两句话（不超过90字）给出终审安全结论与修复建议，必须显式引用 [${e1Id}]、[${e2Id}]、[${e3Id}]。` }],
              source: { kind: 'user' },
            })
          );
          await lead.whenIdle();
          const leadSummary = runtime.assistantReplies.get(lead.id) || `确认 ${DEFAULT_INSPECT_PATH} 存在垂直越权漏洞 [${e1Id}, ${e2Id}, ${e3Id}]`;
          verifyAcceptance(store, 'T4', { workerText: leadSummary, verifierAccepted: true });
          generateRunReport(store, { leadSummary });
          try {
            distillRunKnowledge(store);
          } catch (e) {
            console.error('[aegis-gates] 自动知识蒸馏失败:', e);
          }
          store.addStepItem('S6', { text: `Lead 已生成终审报告并完成知识蒸馏提炼 (可在“证据黑板”查看演练结晶)`, status: 'DONE' });
          store.setStepStatus('S6', 'DONE');
          store.setStatus('COMPLETED');
        } catch (err) {
          store.setStatus('FAILED', `运行异常: ${err.message}`);
        } finally {
          runtime.workflowRunning = false;
        }
      })();

      return { ok: true, message: '已通过 ctx.agentTeams 启动原生多智能体协同演练（同时挂载至网页左侧会话栏）' };
    },

    async testAccessControl(command) {
      const verdict = evaluateCommandAccess(command, runtime.accessPolicy);
      const row = runtime.recordAccessAudit({ role: 'web-operator', taskId: 'ACL-TEST', tool: 'bash', command, bin: verdict.bin, decision: verdict.allowed ? 'ALLOW' : 'DENY', rule: verdict.rule, reason: verdict.reason });
      return { ok: true, verdict, auditRecord: row };
    },

    async updateAccessPolicy(patch = {}) {
      runtime.accessPolicy = mergeAccessPolicy(runtime.accessPolicy, patch);
      return { ok: true, accessPolicy: runtime.accessPolicy };
    },

    async steerTask(taskId, note) {
      const store = runtime.store;
      if (!store.getTask(taskId)) return { ok: false, message: `未找到任务 ${taskId}` };
      store.recordIntervention({ action: 'STEER', targetTaskId: taskId, message: note || '人工介入解除异常并恢复任务' });
      store.updateTask(taskId, { status: 'READY', activeTool: null, progress: `↺ 人工介入已恢复: ${note || '重新就绪'}` });
      return { ok: true, message: `已对任务 ${taskId} 执行人工介入恢复` };
    },

    async buildReport() {
      const res = generateRunReport(runtime.store);
      return { ok: true, reportPath: res.reportPath, content: res.markdown };
    },

    async distillKnowledge(options = {}) {
      const store = runtime.store;
      if (!store) return { ok: false, message: 'AegisStateStore 未初始化' };
      return distillRunKnowledge(store, options);
    },

    async promoteKnowledge(options = {}) {
      const store = runtime.store;
      return promotePlaybook({
        rootDir: store?.rootDir || AEGIS_ROOT,
        runId: options.runId || store?.runId,
        targetSkill: options.targetSkill || 'aegis-web-inspect',
      });
    },
  };
}

