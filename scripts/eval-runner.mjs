/**
 * scripts/eval-runner.mjs
 *
 * 用 `dsh headless` 跑一轮真实模型盲测，并回读该轮落盘的 runDir。
 *
 * 为什么走 dsh headless 而不是在进程内拼 ctx：
 *   Aegis 的取证链路依赖 Harness 的生产插件树（真实 agentTeams、真实工具、真实门禁）。
 *   在评测脚本里手工造一个 ctx 只能测到"我造的那个假 ctx"，测不到线上真实行为；
 *   而 headless profile 加载的就是线上同一套插件，这条链路才有评测意义。
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { AegisGraphDB } from '../src/state/db.mjs';

/**
 * 等这一轮的工兵把证据落盘。
 *
 * headless 主会话先于工兵结束：Lead 的 final 文本回来时，dispatchTaskWave 里的
 * 工兵子会话可能还在取证，此时读 state.json 只会拿到 tasks=RUNNING / evidence=[] 的中间态。
 *
 * 收敛判据只认「任务图真的走完了」：
 *   - 所有任务都进入终态（VERIFIED / UNVERIFIED），或
 *   - S4 不再是 RUNNING。
 * 不能用「文件多久没变」判收敛——进程已经退出时文件同样不再变化，那只是死了，不是做完了。
 *
 * @param {string} runDir
 * @param {number} timeoutMs
 * @returns {Promise<{settled:boolean, waitedMs:number, reason:string}>}
 */
export async function waitForSettled(runDir, timeoutMs = 8 * 60 * 1000) {
  const startedAt = Date.now();
  const POLL_MS = 2000;
  let lastSig = '';
  let lastChangeAt = Date.now();
  console.log(`[eval] 主控发言完毕，开始监听后台工兵攻坚与终态收敛... (runDir: ${path.basename(runDir)})`);

  while (Date.now() - startedAt < timeoutMs) {
    const st = loadStoreState(runDir);

    if (st) {
      const tasks = st.tasks || [];
      const sig = JSON.stringify([
        tasks.map((t) => [t.id, t.status, (t.outputEvidenceIds || []).length]),
        (st.blackboard?.evidence || []).length,
        (st.blackboard?.findings || []).length,
      ]);
      if (sig !== lastSig) {
        lastSig = sig;
        lastChangeAt = Date.now();
        const doneCount = tasks.filter((t) => t.status === 'VERIFIED').length;
        const evCount = (st.blackboard?.evidence || []).length;
        const findCount = (st.blackboard?.findings || []).length;
        console.log(`[eval] 战场态势演进: 任务数 ${tasks.length} (已闭环 ${doneCount}), 实证 [E#] ${evCount}, 漏洞战果 ${findCount}`);
      }

      const done = tasks.length > 0 && tasks.every((t) => ['VERIFIED', 'UNVERIFIED'].includes(t.status));
      if (done) {
        console.log(`[eval] 全图任务已进入终态，收敛完成 (耗时: ${Date.now() - startedAt}ms)`);
        return { settled: true, waitedMs: Date.now() - startedAt, reason: 'all-tasks-terminal' };
      }

      const steps = Array.isArray(st.steps) ? st.steps : [];
      const s4 = steps.find((x) => x.id === 'S4')?.status;
      if (s4 && s4 !== 'RUNNING') {
        console.log(`[eval] S4 执行阶段已结项 (${s4})，收敛完成 (耗时: ${Date.now() - startedAt}ms)`);
        return { settled: true, waitedMs: Date.now() - startedAt, reason: `S4-${s4}` };
      }

      // 兜底：长时间毫无进展就放弃等待，如实标记未收敛，交给评分器按现状打分。
      if (Date.now() - lastChangeAt > 90 * 1000) {
        console.log(`[eval] 90 秒内态势未发生变化，判定收敛停滞`);
        return { settled: false, waitedMs: Date.now() - startedAt, reason: 'stalled' };
      }
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  console.log(`[eval] 达到等待上限 (${timeoutMs}ms)，退出收敛等待`);
  return { settled: false, waitedMs: Date.now() - startedAt, reason: 'timeout' };
}

/**
 * @param {object} opts
 * @param {string} opts.aegisRoot
 * @param {string} opts.goal        自然语言目标（盲：不含任何漏洞提示）
 * @param {number} [opts.timeoutMs]
 * @param {number} [opts.settleTimeoutMs] 主会话退出后等待工兵落盘的上限
 * @returns {Promise<{finalText:string, runDir:string|null, events:Array, exitCode:number, settle:object|null}>}
 */
export function runHeadless({ aegisRoot, goal, timeoutMs = 15 * 60 * 1000, settleTimeoutMs = 8 * 60 * 1000 }) {
  return new Promise((resolve) => {
    const runsBefore = new Set(listRuns(aegisRoot));

    const child = spawn('bash', [path.join(aegisRoot, 'scripts/dsh.sh'), 'headless', '--json', goal], {
      cwd: aegisRoot,
      env: { ...process.env, AEGIS_SYNC_WAIT: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let out = '';
    let err = '';
    child.stdout.on('data', (d) => {
      const text = d.toString();
      out += text;
      for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (trimmed.startsWith('{')) {
          try {
            const ev = JSON.parse(trimmed);
            if (ev.type === 'tool_call') {
              const cmd = ev.input?.command || ev.input?.taskId || ev.input?.targetUrl || '';
              console.log(`[headless] 🛠️ 工具调用: ${ev.tool} ${cmd ? `("${cmd.slice(0, 80)}")` : ''}`);
            } else if (ev.type === 'tool_result') {
              const resPreview = String(ev.result || '').split('\n')[0].slice(0, 80);
              console.log(`[headless] ↩️ 工具回显: ${resPreview}...`);
            } else if (ev.type === 'status' && ev.phase === 'turn_start') {
              console.log(`[headless] 🌀 轮次 ${ev.turn} 开始思考`);
            } else if (ev.type === 'final') {
              console.log(`[headless] 🏁 主控终审总结已输出 (${ev.text?.length || 0} 字符)`);
            }
          } catch {}
        }
      }
    });
    child.stderr.on('data', (d) => { err += d.toString(); });

    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);

    child.on('exit', async (code) => {
      clearTimeout(timer);
      const events = out
        .split('\n')
        .filter((l) => l.trim().startsWith('{'))
        .map((l) => { try { return JSON.parse(l); } catch { return null; } })
        .filter(Boolean);

      const finals = events.filter((e) => e.type === 'final');
      const finalText = finals.length ? String(finals[finals.length - 1].text || '') : '';

      // 找本轮新建的 run 目录（Aegis 插件在 AEGIS_ROOT/runs 下按 runId 建目录）
      const after = listRuns(aegisRoot);
      const fresh = after.filter((r) => !runsBefore.has(r));
      const runDir = fresh.length ? path.join(aegisRoot, 'runs', fresh.sort().pop()) : null;

      // Lead 的 final 事件先于工兵落盘：工兵是异步子会话，headless 退出时它们可能仍在取证。
      // 直接读 state.json 会拿到 tasks=RUNNING / evidence=0 的中间态，把真实战果记成 0 分。
      const settle = runDir ? await waitForSettled(runDir, settleTimeoutMs) : null;

      if (process.env.AEGIS_EVAL_VERBOSE && err) process.stderr.write(err);
      resolve({ finalText, runDir, events, exitCode: code ?? 1, stderr: err, settle });
    });

    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ finalText: '', runDir: null, events: [], exitCode: 1, stderr: String(e) });
    });
  });
}

function listRuns(aegisRoot) {
  try {
    return fs.readdirSync(path.join(aegisRoot, 'runs'));
  } catch {
    return [];
  }
}

/** 从 runDir 里把 store 状态读回来（WAL 只读直连 graph.db，兼容老目录 state.json） */
export function loadStoreState(runDir) {
  if (!runDir) return null;
  const dbPath = path.join(runDir, 'graph.db');
  if (fs.existsSync(dbPath)) {
    let db = null;
    try {
      db = new AegisGraphDB(dbPath, { runDir, readonly: true });
      return db.exportSnapshot();
    } catch {
      // 回落尝试老目录 state.json
    } finally {
      db?.close?.();
    }
  }
  const p = path.join(runDir, 'state.json');
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

/** 读 report.md 作为兜底的终审文本 */
export function readReport(runDir) {
  if (!runDir) return '';
  const p = path.join(runDir, 'report.md');
  try { return fs.readFileSync(p, 'utf8'); } catch { return ''; }
}
