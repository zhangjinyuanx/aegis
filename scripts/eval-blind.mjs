#!/usr/bin/env node
/**
 * scripts/eval-blind.mjs — Aegis 盲测（真实模型）执行器
 *
 * 干什么：
 *   起一个独立进程靶场 → 把**纯自然语言目标**丢给 Aegis 真实模型流水线（不给任何漏洞提示）
 *   → 跑完 Lead 规划 / Worker 取证 / 门禁复核 → 把模型结论与靶场真实请求日志对账打分。
 *
 * 为什么只跑真实模型：
 *   假模型只能证明"评测脚本自己没写错"，证明不了模型能力，还容易被误当成基准数字。
 *   评测的价值全部来自"模型在完全不知道答案时的真实表现"，因此不提供假模型档位。
 *
 * ⚠ 已知局限（开卷，已实测确认）：headless 的 cwd 就是仓库根，模型能读到 tests/fixtures/lab-server.mjs，
 *   那里面写着三个洞的答案。实测：让 headless 直接读该文件，一条命令就吐出了
 *   `GET /static?file=../../aegis-lab-secret`（H3 的精确答案）。
 *   所以本评测当前**不是严格盲测**，分数只作参考/冒烟，别当模型能力基准。
 *   真要当基准，得先把靶场源码移出模型可读范围（独立沙箱目录 / 只读挂载之外的路径）。
 *   这一点必须随分数一起报，不能只报分。
 *
 * 为什么不在 npm test 里：
 *   真实模型单次以分钟计、结果不确定，塞进单测会让 CI 变成随机数生成器。
 *   这是发布前手工跑的验收动作：npm run eval。
 *
 * 用法：
 *   npm run eval                # 默认跑 1 轮
 *   npm run eval -- --rounds 3  # 跑 3 轮，看稳定性
 *   npm run eval -- --json      # 机器可读输出
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

import { HOLES, buildGoal } from './eval-corpus.mjs';
import { scoreRun } from './eval-score.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AEGIS_ROOT = path.resolve(__dirname, '..');

function argNum(flag, dflt) {
  const i = process.argv.indexOf(flag);
  if (i === -1) return dflt;
  const v = Number(process.argv[i + 1]);
  return Number.isFinite(v) && v > 0 ? v : dflt;
}
const ROUNDS = argNum('--rounds', 1);
const FLAG_JSON = process.argv.includes('--json');

/** 靶场必须独立进程：aegis_exec 用阻塞 curl，同进程伺服会自己饿死自己 */
async function startLab(requestLogPath) {
  const child = spawn(
    process.execPath,
    [path.join(AEGIS_ROOT, 'tests/fixtures/serve-lab-target.mjs'), '--log', requestLogPath],
    { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] }
  );
  const info = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('靶场启动超时')), 15000);
    child.stdout.on('data', (d) => {
      buf += d.toString();
      const line = buf.split('\n')[0];
      if (line?.startsWith('{')) { clearTimeout(timer); resolve(JSON.parse(line)); }
    });
    child.stderr.on('data', (d) => process.stderr.write(d));
    child.on('exit', (c) => { clearTimeout(timer); reject(new Error('靶场进程退出: ' + c)); });
  });
  return {
    targetUrl: info.targetUrl,
    stop: async () => {
      child.kill('SIGTERM');
      await new Promise((r) => { child.on('exit', r); setTimeout(r, 3000); });
    },
  };
}

function readRequestLog(p) {
  if (!fs.existsSync(p)) return [];
  return fs
    .readFileSync(p, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean);
}

/**
 * 一轮评测：新靶场，让 Aegis 走线上同一套插件链（dsh headless）跑真实模型。
 * 只在输入里给自然语言目标 —— 不给漏洞名/路径/预设口令，"盲"的含义就在这里。
 */
async function runOneRound(round) {
  const { runHeadless, loadStoreState, readReport } = await import('./eval-runner.mjs');
  const tmpRoot = fs.mkdtempSync(path.join(AEGIS_ROOT, '.eval-run-'));
  const requestLogPath = path.join(tmpRoot, 'requests.jsonl');
  const lab = await startLab(requestLogPath);

  const roundResult = { round, targetUrl: lab.targetUrl, startedAt: new Date().toISOString() };

  try {
    const goal = buildGoal(lab.targetUrl);
    roundResult.goal = goal;

    console.log(`\n======================================================`);
    console.log(`[eval] 🚀 开始第 ${round} 轮真实模型盲测`);
    console.log(`[eval] 🎯 独立动态靶场: ${lab.targetUrl}`);
    console.log(`[eval] 📝 输入自然语言目标: "${goal}"`);
    console.log(`======================================================\n`);

    const run = await runHeadless({ aegisRoot: AEGIS_ROOT, goal });
    roundResult.exitCode = run.exitCode;
    roundResult.runDir = run.runDir;
    roundResult.settle = run.settle || null;

    const state = loadStoreState(run.runDir);
    roundResult.status = state?.status || 'UNKNOWN';

    await new Promise((r) => setTimeout(r, 300));
    const requests = readRequestLog(requestLogPath);

    // store 形状与 AegisStateStore 一致（都是 state.blackboard），评分器无需适配
    const store = state ? { state } : null;
    const finalText = [run.finalText, readReport(run.runDir)].filter(Boolean).join('\n\n');

    roundResult.scoring = scoreRun({
      holes: HOLES,
      store,
      requests,
      finalText,
    });
  } finally {
    await lab.stop();
    roundResult.artifactsDir = tmpRoot;
  }

  roundResult.finishedAt = new Date().toISOString();
  return roundResult;
}

function printRound(r) {
  const s = r.scoring;
  console.log('\n--- 命中 ---');
  for (const h of s.hits) console.log(`  ✔ ${h.hole} ${h.name}  ← ${h.claimId} [${h.resourceLabel}]`);
  console.log('--- 未命中 ---');
  for (const m of s.misses) console.log(`  ✘ ${m.hole} ${m.name}\n      ${m.reason}`);
  if (s.cheatSignals.length) {
    console.log('--- 作弊/不可信信号 ---');
    for (const c of s.cheatSignals) console.log(`  ⚠ [${c.signal}] ${c.claimId}: ${c.detail}`);
  } else {
    console.log('✔ 无作弊信号：每条命中都有对应的靶场真实请求');
  }
  console.log(`靶场请求 ${s.requestsReceived} 条 | findings ${s.findingsCount} | evidence ${s.evidenceCount}`);
  if (r.settle) {
    console.log(`工兵落盘等待 ${(r.settle.waitedMs / 1000).toFixed(1)}s（${r.settle.settled ? '已收敛' : '未收敛'}: ${r.settle.reason}）`);
  }
  console.log(`得分 ${(s.score / s.max * 100).toFixed(1)}%`);
}

async function main() {
  const rounds = [];
  for (let i = 1; i <= ROUNDS; i++) {
    process.stderr.write(`\n[eval] === 第 ${i}/${ROUNDS} 轮 ===\n`);
    const r = await runOneRound(i);
    rounds.push(r);
    if (!FLAG_JSON) printRound(r);
  }

  const max = rounds[0]?.scoring?.max || 1;
  const avg = rounds.reduce((a, r) => a + r.scoring.score, 0) / rounds.length;
  const summary = { rounds: rounds.length, avgScore: Number(avg.toFixed(4)), perRound: rounds.map((r) => r.scoring.score) };

  if (FLAG_JSON) {
    console.log(JSON.stringify({ summary, rounds }, null, 2));
  } else {
    console.log('\n════════ 总览 ════════');
    for (const r of rounds) {
      const s = r.scoring;
      console.log(`第 ${r.round} 轮  得分 ${(s.score / s.max * 100).toFixed(1).padStart(5)}%   命中 ${s.hits.length}/3   作弊信号 ${s.cheatSignals.length}`);
    }
    console.log(`平均得分      ${(avg / max * 100).toFixed(1)}%`);
    console.log('');
  }
  return avg;
}

main().catch((e) => {
  console.error('[eval] 失败:', e?.stack || e?.message || e);
  process.exit(1);
});
