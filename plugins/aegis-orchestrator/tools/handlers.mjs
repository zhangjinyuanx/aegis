import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { verifyAcceptance } from '../../../src/core/gates.mjs';

const execFileAsync = promisify(execFile);
const SCRIPTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scripts');
const VERIFY_POCS_SCRIPT = path.join(SCRIPTS_DIR, 'verify-pocs.py');
const AEGIS_QUERY_SCRIPT = path.join(SCRIPTS_DIR, 'aegis-query.py');

function resolveWindow(total, offset = 1, limit, defaultLimit = 150, maxLimit = 500) {
  const maxItems = Math.min(Math.max(Math.trunc(Number(limit) || defaultLimit), 1), maxLimit);
  const rawOffset = Math.trunc(Number(offset));
  const startIdx = Number.isFinite(rawOffset) && rawOffset < 0
    ? Math.max(0, total + rawOffset)
    : Math.max(0, (Number.isFinite(rawOffset) && rawOffset > 0 ? rawOffset : 1) - 1);
  return { startIdx, endLimit: Math.min(total, startIdx + maxItems) };
}

function sliceLines(raw, offset = 1, limit = 150, maxChars = 12000, query = '') {
  const rawLines = String(raw ?? '').replace(/\r?\n$/, '').split(/\r?\n/);
  const q = String(query || '').trim().toLowerCase();
  const entries = rawLines
    .map((line, i) => [i + 1, line])
    .filter(([, line]) => !q || line.toLowerCase().includes(q));
  const { startIdx, endLimit } = resolveWindow(entries.length, offset, limit, 150, 500);
  const out = [];
  let charCount = 0;
  let endIdx = startIdx;
  let charTruncated = false;
  for (let i = startIdx; i < endLimit; i++) {
    const [lineNo, text] = entries[i];
    const formatted = `${lineNo}: ${text}`;
    if (charCount + formatted.length > maxChars) {
      if (out.length === 0) {
        out.push(`${formatted.slice(0, maxChars)}... [单行过长已按 ${maxChars} 字符截断]`);
        endIdx = i + 1;
      }
      charTruncated = true;
      break;
    }
    out.push(formatted);
    charCount += formatted.length + 1;
    endIdx = i + 1;
  }
  return {
    totalLines: rawLines.length,
    ...(q ? { matchedLines: entries.length } : {}),
    startLine: entries.length === 0 ? 0 : startIdx + 1,
    endLine: endIdx,
    truncated: charTruncated || endIdx < entries.length || startIdx > 0,
    content: out.join('\n'),
  };
}

function paginateItems(items, offset = 1, limit = 50, query = '') {
  const q = String(query || '').trim().toLowerCase();
  const filtered = q ? items.filter((item) => JSON.stringify(item).toLowerCase().includes(q)) : items;
  const { startIdx, endLimit } = resolveWindow(filtered.length, offset, limit, 50, 200);
  const sliced = filtered.slice(startIdx, endLimit);
  return {
    count: filtered.length,
    total: filtered.length,
    offset: filtered.length === 0 ? 0 : startIdx + 1,
    returned: sliced.length,
    truncated: endLimit < filtered.length || startIdx > 0,
    items: sliced,
  };
}

export function createToolHandlers(runtime) {
  const requireStore = (exec) => {
    const store = runtime.getRunStore?.(exec?.agent) ?? null;
    if (!store) {
      throw new Error('AEGIS_RUN_NOT_INITIALIZED: 活跃运行实例不存在，请先通过主控首轮用户消息触发创建');
    }
    return store;
  };

  const listStatusIds = (store) => ({
    ready: store.state.tasks.filter((t) => t.status === 'READY').map((t) => t.id),
    waiting: store.state.tasks.filter((t) => t.status === 'WAITING_DEPS').map((t) => t.id),
  });

  return {
    async aegis_create_plan(args = {}, exec = null) {
      const store = requireStore(exec);
      if ((store.state?.tasks?.length || 0) > 0) {
        throw new Error('AEGIS_PLAN_ALREADY_EXISTS: 当前运行已建立初始任务图，扩图、改绑或废止请调用 aegis_update_plan');
      }
      const targetUrl = String(args.targetUrl || '').trim().replace(/\/+$/, '');
      if (!targetUrl) {
        throw new Error('AEGIS_TARGET_REQUIRED: 未能从自然语言目标中指定目标地址 (targetUrl)，拒绝在无目标的情况下建立任务图');
      }
      const parsedTasks = Array.isArray(args.tasks) ? args.tasks : [];
      if (!parsedTasks.length) {
        throw new Error('AEGIS_PLAN_EMPTY: tasks 不能为空，必须按目标自主拆解出真实任务拓扑');
      }

      const goalSummary = String(args.goalSummary || `对目标 ${targetUrl} 执行自主安全取证`);
      store.setScope({ rawInput: goalSummary, targetUrl, authorized: true });
      store.setStatus('RUNNING');

      const seen = new Set();
      const created = [];
      for (const t of parsedTasks) {
        const id = String(t.id || '').trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const taskObj = store.upsertTask({
          id,
          title: String(t.title || '').trim() || '未命名任务',
          guidance: t.guidance !== undefined ? String(t.guidance) : '',
          role: t.role ? String(t.role) : 'worker',
          dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn : [],
          timeoutMinutes: t.timeoutMinutes,
        });
        created.push({ id: taskObj.id, title: taskObj.title, status: taskObj.status });
      }

      store.graphDB?._resolveDependencies?.();
      const { ready, waiting } = listStatusIds(store);
      return {
        ok: true,
        runId: store.runId,
        targetUrl,
        created,
        ready,
        waiting,
        nextAction: ready.length > 0
          ? `初始任务图已落库（不自动发车）；请显式调用 aegis_dispatch_plan 派发就绪节点: ${JSON.stringify(ready)}`
          : '初始任务图已落库，当前无 READY 节点',
      };
    },

    async aegis_update_plan(args = {}, exec = null) {
      const store = requireStore(exec);
      if ((store.state?.tasks?.length || 0) === 0) {
        throw new Error('AEGIS_PLAN_NOT_CREATED: 当前运行尚未建立初始任务图，请先调用 aegis_create_plan');
      }
      const parsedTasks = Array.isArray(args.tasks) ? args.tasks : [];
      if (!parsedTasks.length) {
        throw new Error('AEGIS_PLAN_EMPTY: tasks 不能为空，请至少提供 1 个要新增、修订或废止的任务节点');
      }

      const seen = new Set();
      const created = [];
      const updated = [];
      const skipped = [];
      for (const t of parsedTasks) {
        const id = String(t.id || '').trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const existing = store.getTask(id);
        if (!existing) {
          const title = String(t.title || '').trim();
          if (!title) {
            skipped.push({ id, status: 'INVALID_NEW_TASK', reason: '扩图新增节点必须提供 title' });
            continue;
          }
          const taskObj = store.upsertTask({
            id,
            title,
            guidance: t.guidance !== undefined ? String(t.guidance) : '',
            role: t.role ? String(t.role) : 'worker',
            dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn : [],
            timeoutMinutes: t.timeoutMinutes,
          });
          created.push({ id: taskObj.id, title: taskObj.title, status: taskObj.status });
          continue;
        }
        if (!['WAITING_DEPS', 'READY'].includes(existing.status)) {
          skipped.push({
            id,
            status: existing.status,
            reason: '节点已执行或进入只读终态，换路请在本次 aegis_update_plan 中新建分支编号（如 T#B）',
          });
          continue;
        }
        const retire = String(t.status || '').toUpperCase() === 'UNVERIFIED';
        const taskObj = store.upsertTask({
          id,
          title: t.title || existing.title,
          guidance: t.guidance !== undefined ? String(t.guidance) : (existing.guidance || ''),
          role: t.role ? String(t.role) : (existing.role || 'worker'),
          timeoutMinutes: t.timeoutMinutes,
          ...(retire ? { status: 'UNVERIFIED', resultSummary: String(t.guidance || t.reason || '主控废止/改道') } : {}),
          dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn : undefined,
        });
        updated.push({ id: taskObj.id, title: taskObj.title, status: taskObj.status });
      }

      store.graphDB?._resolveDependencies?.();
      runtime.actions?.settleRunIfComplete?.(store);

      const { ready, waiting } = listStatusIds(store);
      return {
        ok: true,
        runId: store.runId,
        ...(created.length > 0 ? { created } : {}),
        ...(updated.length > 0 ? { updated } : {}),
        ...(skipped.length > 0 ? { skipped } : {}),
        ready,
        waiting,
        nextAction: ready.length > 0
          ? `任务图更新已完成（不自动发车）；如需派发请调用 aegis_dispatch_plan: ${JSON.stringify(ready)}`
          : '任务图更新已完成，当前无 READY 节点',
      };
    },

    async aegis_dispatch_plan(args = {}, exec = null) {
      const store = requireStore(exec);
      const taskIds = (Array.isArray(args.taskIds) ? args.taskIds : [])
        .map((id) => String(id || '').trim())
        .filter(Boolean);
      if (!taskIds.length) {
        throw new Error('AEGIS_DISPATCH_EMPTY: taskIds 不能为空，请明确指定要派发的就绪任务 ID 列表');
      }
      if (typeof runtime.actions?.dispatchBatch !== 'function') {
        throw new Error('AEGIS_DISPATCHER_UNAVAILABLE: 工作流派发引擎未挂载');
      }

      const syncWait = Boolean(args.syncWait || process.env.AEGIS_SYNC_WAIT);
      const { dispatched, rejected } = await runtime.actions.dispatchBatch(taskIds, {
        store,
        lead: exec?.agent || null,
        syncWait,
        maxTasks: Number(args.maxTasks) || Infinity,
      });

      const { ready, waiting } = listStatusIds(store);
      return {
        ok: dispatched.length > 0,
        runId: store.runId,
        dispatched,
        ...(rejected.length > 0 ? { rejected } : {}),
        ready,
        waiting,
        nextAction: dispatched.length > 0
          ? (syncWait
              ? (ready.length > 0
                  ? `本波点名任务已执行完毕；如需完善并派发新解锁的 READY 节点 ${JSON.stringify(ready)}，请按需调 aegis_update_plan 后再调 aegis_dispatch_plan`
                  : '本波点名任务已执行完毕；当前无 READY 节点，请根据战果决定扩图或总结')
              : '本次点名的就绪工兵已派发至后台；主控请进入待命状态，工兵交卷并通过门禁后会通过 Agent Teams 原生信箱主动向您汇报。')
          : '本次未派发任何任务；请检查 rejected 原因（仅 READY 节点可派发）',
      };
    },

    async aegis_stop_task(args = {}, exec = null) {
      const taskId = String(args.taskId || '').trim();
      if (!taskId) return { ok: false, verdict: 'REJECT', reason: '请明确传入当前任务的 taskId' };
      const status = String(args.status || 'COMPLETED').toUpperCase();
      const summary = String(args.summary || '').trim();
      const explanation = String(args.explanation || '').trim();
      const evidenceId = String(args.evidenceId || '').trim();
      const discoveredEndpoints = Array.isArray(args.discoveredEndpoints) ? args.discoveredEndpoints : [];
      const store = requireStore(exec);
      const db = store.graphDB;
      const task = store.getTask(taskId);
      if (!task) return { ok: false, reason: `未找到任务 ${taskId}` };

      // 1. 实质性活动校验 (Activity Check)：检查该任务是否有执行过工具命令
      const producedIds = task.outputEvidenceIds || [];
      if (producedIds.length === 0) {
        return { ok: false, taskId, verdict: 'REJECT', reason: '工兵未执行任何工具命令，拒绝空头停机' };
      }

      // 2. 严格校验工兵认领的本任务核心证据（不再静默替换为末尾证据，防止 explanation 写错对象）
      if (!evidenceId || !producedIds.includes(evidenceId)) {
        return {
          ok: false,
          taskId,
          verdict: 'REJECT',
          reason: `请传入本任务真实产出的证据编号 evidenceId（可选: ${producedIds.join(', ')}）`,
        };
      }

      // 3. 先执行单一准出验收门禁，通过依赖检查与实证校验后再原子落盘 claimedEvidenceId / 终态
      const acc = verifyAcceptance(store, taskId, {
        workerText: summary,
        claimedEvidenceId: evidenceId,
        claimExplanation: explanation,
        stopReason: status,
      });

      if (!acc.ok && !acc.interrupted) {
        return { ok: false, taskId, verdict: 'REJECT', reason: acc.reason };
      }

      if (explanation && db?.updateExchangeSummary) {
        db.updateExchangeSummary(evidenceId, explanation);
      }

      // 4. 沉淀已探明的端点资产 (Asset Endpoints)
      if (db?.recordEndpoint) {
        const targetHost = task.targetAssetId || store.state.scope?.targetUrl || '127.0.0.1';
        for (const ep of discoveredEndpoints) {
          if (ep?.path) {
            try {
              db.recordEndpoint({
                assetId: targetHost,
                method: (ep.method || 'GET').toUpperCase(),
                path: ep.path,
                statusCode: ep.statusCode || 200,
                summary: ep.summary || '',
                sampleEvidenceId: evidenceId,
              });
            } catch {}
          }
        }
      }

      if (summary) {
        store.addObservation({
          role: task.role || 'discovery-worker',
          taskId,
          text: summary,
          evidenceIds: [evidenceId],
        });
      }

      // 5. 若确认出漏洞，结构化登记战果 (Finding，由 store.addFinding 单口落盘 graph.db + state)
      if (args.findingTitle) {
        const title = String(args.findingTitle);
        const sev = String(args.severity || 'HIGH').toUpperCase();
        const repCmd = String(args.reproductionCommand || '');

        store.addFinding({
          role: 'worker',
          taskId,
          assetId: task.targetAssetId,
          title,
          severity: sev,
          text: summary,
          evidenceIds: [evidenceId],
          verifierEvidenceId: evidenceId,
          reproductionCommand: repCmd,
        });
      }

      const hypothesisText = String(args.hypothesis || '').trim();
      if (hypothesisText && hypothesisText !== summary) {
        store.addHypothesis({
          role: task.role || 'discovery-worker',
          taskId,
          text: hypothesisText,
          confidence: '高',
          evidenceIds: [evidenceId],
        });
      }

      const allVerified = store.state.tasks.length > 0 && store.state.tasks.every((t) => t.status === 'VERIFIED');

      return {
        ok: true,
        taskId,
        verdict: acc.ok ? 'VERIFIED' : 'UNVERIFIED',
        claimedEvidenceId: evidenceId,
        reason: acc.reason,
        unlockedReadyTasks: store.state.tasks.filter((t) => t.status === 'READY').map((t) => t.id),
        allTasksCompleted: allVerified,
      };
    },

    async aegis_record_asset(args = {}, exec = null) {
      const store = requireStore(exec);
      const host = String(args.host || '').trim();
      if (!host) {
        throw new Error('AEGIS_HOST_REQUIRED: 请明确提供目标主机 IP 或域名 (host)');
      }
      const asset = store.recordAsset({
        host,
        port: args.port ? Number(args.port) : null,
        protocol: args.protocol || 'tcp',
        service: args.service || null,
        banner: args.banner || null,
        state: args.state || 'DISCOVERED',
        tags: args.tags || '',
      });
      return { ok: true, asset, message: `资产 [${asset.id}] 已沉淀入库 (graph.db) 并同步生成 blackboard.md` };
    },

    async aegis_record_credential(args = {}, exec = null) {
      const store = requireStore(exec);
      const cred = store.recordCredential({
        username: String(args.username || '').trim(),
        password: args.password ? String(args.password).trim() : null,
        credentialType: args.credentialType || 'PASSWORD',
        sourceAssetId: args.sourceAsset ? String(args.sourceAsset).trim() : null,
        usablePattern: args.usableOn ? String(args.usableOn).trim() : null,
      });
      return { ok: true, credential: cred, message: `凭据 [${cred.id}] (${cred.username}) 已加入凭据池 (graph.db) 并同步生成 blackboard.md` };
    },

    async aegis_read_evidence(args = {}, exec = null) {
      const store = requireStore(exec);
      const rawId = String(args.id || '').trim().replace(/^\[|\]$/g, '').toUpperCase();
      if (!rawId) throw new Error('AEGIS_EVIDENCE_ID_REQUIRED: 请传入编号（如 E137、T10、F1/O2/H1/R3/CRED-1、清单 E/F/O/H/R/A/C 或 BLACKBOARD）');
      const query = String(args.query || '').trim();

      if (rawId === 'BLACKBOARD' || rawId === 'BB') {
        const bb = store.state?.blackboard || {};
        const md = store.graphDB?.compileBlackboardMarkdown?.() || '';
        const countsNote = `\n> 黑板附加记录: 观测 O(${bb.observations?.length || 0}) | 假设 H(${bb.hypotheses?.length || 0}) | 门禁审查 R(${bb.reviews?.length || 0}) | 实证 E(${bb.evidence?.length || 0}) —— 可传 "E"/"O"/"H"/"R"/"A"/"C" 或具体编号/query 查询\n`;
        return { ok: true, id: 'BLACKBOARD', ...sliceLines(md + countsNote, args.offset, args.limit, 12000, query) };
      }

      const bb = store.state?.blackboard || {};
      const listLoaders = {
        E: () => (bb.evidence || []).map((ev) => ({
          id: ev.id,
          taskId: ev.taskId || null,
          role: ev.role || 'worker',
          tool: ev.tool || 'bash',
          bytes: ev.bytes || 0,
          summary: ev.summary || '',
        })),
        F: () => bb.findings || [],
        O: () => bb.observations || [],
        H: () => bb.hypotheses || [],
        R: () => bb.reviews || [],
        A: () => store.graphDB?.getAssets?.() || [],
        ASSETS: () => store.graphDB?.getAssets?.() || [],
        C: () => store.graphDB?.getCredentials?.() || [],
        CREDS: () => store.graphDB?.getCredentials?.() || [],
        CREDENTIALS: () => store.graphDB?.getCredentials?.() || [],
      };

      if (listLoaders[rawId]) {
        const category = { ASSETS: 'A', CREDS: 'C', CREDENTIALS: 'C' }[rawId] || rawId;
        return { ok: true, category, ...paginateItems(listLoaders[rawId](), args.offset, args.limit, query) };
      }

      const itemMatch = rawId.match(/^(?:([FOHR])(\d+)|CRED-(\d+))$/);
      if (itemMatch) {
        const cat = itemMatch[1] || 'C';
        const item = listLoaders[cat]().find((x) => String(x.id).toUpperCase() === rawId);
        return item ? { ok: true, item } : { ok: false, error: `未找到记录 ${rawId}` };
      }

      const formatTaskEvidencePage = (id, meta, evList, fallbackSummary = '') => {
        const items = evList.map((ev) => ({
          id: ev.id,
          tool: ev.tool || 'bash',
          bytes: ev.bytes ?? ev.byte_size ?? 0,
          summary: ev.summary || ev.tool || '',
        }));
        const page = paginateItems(items, args.offset, args.limit, query);
        return {
          ok: true,
          id,
          title: meta.title,
          status: meta.status,
          stopReason: meta.stopReason ?? null,
          summary: meta.summary || fallbackSummary(page.total),
          evidenceCount: page.total,
          truncated: page.truncated,
          evidence: page.items,
        };
      };

      if (rawId === 'LEAD') {
        return formatTaskEvidencePage(
          'LEAD',
          { title: '主控 (Lead) 自跑直采实证', status: 'LEAD' },
          store.graphDB?.getExchanges?.('LEAD') || [],
          (total) => `共收录主控自跑实证 ${total} 条`
        );
      }

      if (/^T\d+[A-Z0-9]*$/.test(rawId)) {
        const task = store.getTask(rawId);
        if (!task) return { ok: false, error: `未找到任务 ${rawId}` };
        const evList = (task.outputEvidenceIds || []).map((eid) => store.getEvidence(eid) || { id: eid });
        return formatTaskEvidencePage(
          rawId,
          {
            title: task.title,
            status: task.status,
            stopReason: task.stopReason || null,
            summary: task.resultSummary || task.progress || '',
          },
          evList,
          () => ''
        );
      }

      const ev = store.readEvidenceContent(rawId);
      if (!ev) return { ok: false, error: `未找到实证 ${rawId}` };
      return {
        ok: true,
        id: ev.id,
        taskId: ev.taskId || null,
        tool: ev.tool,
        command: ev.metadata?.command || '',
        bytes: ev.bytes || 0,
        ...sliceLines(ev.raw, args.offset, args.limit, 12000, query),
      };
    },

    async aegis_script(args = {}, exec = null) {
      const store = requireStore(exec);
      const db = store.graphDB;
      if (!db) return { ok: false, error: '当前运行尚未初始化图数据库，无法操作脚本资产' };

      const action = String(args.action || '').toLowerCase();
      const name = String(args.name || '').trim();
      const agentId = exec?.agent?.id;
      const autoTaskId =
        (agentId && runtime.agentTasks?.get(agentId)) ||
        (agentId && runtime.agentRoles?.get(agentId) === 'lead' ? 'LEAD' : null) ||
        null;

      if (action === 'list') {
        const scripts = db.getScripts?.() || [];
        return { ok: true, count: scripts.length, scripts };
      }

      if (action === 'get') {
        if (!name) return { ok: false, error: '查询脚本详情必须提供 name' };
        const script = db.getScript?.(name);
        if (!script) return { ok: false, error: `未找到脚本资产: ${name}` };
        return { ok: true, script };
      }

      if (action === 'upsert') {
        const items = Array.isArray(args.scripts) ? args.scripts : [];
        if (!items.length) return { ok: false, error: 'upsert 必须提供非空 scripts 数组' };
        const updated = [];
        const rejected = [];
        for (const sc of items) {
          const itemName = String(sc?.name || '').trim();
          const saved = db.upsertScript?.({
            name: itemName,
            purpose: sc?.purpose ?? '',
            usage: sc?.usage ?? '',
            taskId: autoTaskId,
          });
          if (saved) updated.push(saved);
          else rejected.push({ name: itemName || '(empty)', reason: '首次新增脚本必须同时提供 name、purpose 与 usage' });
        }
        if (updated.length > 0) db.compileBlackboardMarkdown?.();
        return { ok: rejected.length === 0, count: updated.length, scripts: updated, rejected };
      }

      if (action === 'delete') {
        if (!name) return { ok: false, error: '删除脚本资产必须提供 name' };
        const res = db.deleteScript?.(name) || { deleted: false, name };
        if (!res.deleted) return { ok: false, error: `未找到要删除的脚本资产: ${name}` };
        db.compileBlackboardMarkdown?.();
        return { ok: true, deleted: true, name };
      }

      return { ok: false, error: `不支持的 action: ${args.action}` };
    },

    async aegis_finish_run(args = {}, exec = null) {
      const store = requireStore(exec);
      const runDir = store.runDir;
      if (!runDir || !fs.existsSync(runDir)) {
        return { ok: false, error: '当前运行目录不存在，无法执行收尾' };
      }

      const runningTasks = (store.state?.tasks || [])
        .filter((t) => t.status === 'RUNNING')
        .map((t) => ({ id: t.id, title: t.title }));
      if (runningTasks.length > 0 && !args.force) {
        return {
          ok: false,
          error: `仍有 ${runningTasks.length} 个子任务处于 RUNNING 状态，请先等待完成或调用 interrupt_agent 止损（强制收尾可传 force: true）`,
          runningTasks,
        };
      }

      store.setStatus('COMPLETED');
      const elapsedSeconds = store.getElapsedSeconds();
      const timing = {
        startedAt: store.state.startedAt,
        completedAt: store.state.completedAt,
        elapsedSeconds,
        elapsedMinutes: Math.round((elapsedSeconds / 60) * 10) / 10,
        elapsedFormatted: store.formatElapsed(),
      };

      const workDir = path.join(runDir, 'work');
      const hasPocs =
        fs.existsSync(workDir) &&
        fs.readdirSync(workDir).some((name) => /^poc_.*\.py$/.test(name));

      let pocVerify = null;
      if (hasPocs) {
        const timeoutSec = Math.min(300, Math.max(1, Math.trunc(Number(args.timeout) || 60)));
        const jsonPath = path.join(runDir, 'poc-verify.json');
        try {
          const { stdout } = await execFileAsync(
            'python3',
            [VERIFY_POCS_SCRIPT, runDir, '--timeout', String(timeoutSec), '--json-out', jsonPath],
            { maxBuffer: 4 * 1024 * 1024 }
          );
          const parsed = fs.existsSync(jsonPath) ? JSON.parse(fs.readFileSync(jsonPath, 'utf8')) : null;
          pocVerify = {
            ok: true,
            jsonPath,
            summary: parsed?.summary || null,
            results: parsed?.results || [],
            reportText: String(stdout || '').trim(),
          };
        } catch (err) {
          pocVerify = {
            ok: false,
            error: `PoC 批量验证运行失败: ${err?.stderr?.trim() || err?.message || String(err)}`,
          };
        }
      }

      const queryCwd = store.rootDir || process.cwd();
      let transcriptSynced = false;
      let taskSummary = '';
      try {
        await execFileAsync('python3', [AEGIS_QUERY_SCRIPT, 'sync', runDir], {
          cwd: queryCwd,
          timeout: 15000,
          maxBuffer: 2 * 1024 * 1024,
        });
        transcriptSynced = true;
      } catch {}
      try {
        const { stdout } = await execFileAsync('python3', [AEGIS_QUERY_SCRIPT, 'summary', runDir], {
          cwd: queryCwd,
          timeout: 15000,
          maxBuffer: 2 * 1024 * 1024,
        });
        taskSummary = String(stdout || '').trim();
      } catch {}

      const reportPath = path.join(runDir, 'report.md');
      return {
        ok: true,
        runId: store.runId,
        reportPath,
        timing,
        pocVerify,
        transcriptSynced,
        taskSummary,
        nextWorkflow:
          `收尾停表已完成。请依次执行：1) 调用 skill("final-report")，结合上述 timing/pocVerify/taskSummary 输出终审战报，并用 write 工具同步落盘至 ${reportPath}；2) 调用 skill("self-learning")，基于已预导出的轨迹与总览复盘并向用户提出改进建议（未经确认禁改文件）。`,
      };
    },
  };
}

