import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * 双角色体系:
 * 1. lead: 战术规划与调度大脑
 * 2. worker: 通用执行工兵 (统一承接所有探测、攻坚、日志审计与取证意图)
 *
 * 复核不再作为一个可被规划的角色存在。它曾经是个"verifier"角色，但那种形态下
 * 复核任务只是普通子智能体跑一遍总结，对任何任务的准出都没有影响——完全取决于
 * Lead 是否想到要规划它。现在确定性复核内置在主流程里（必然执行），
 * 模型价值判断则走 core/verifiers.mjs 的插件插槽（装上才有）。
 */
export const CORE_ROLES = ['lead', 'worker'];

export function normalizeRole(role) {
  if (!role) return 'worker';
  const r = String(role).toLowerCase().trim();
  if (r.includes('lead') || r.includes('planner')) return 'lead';
  // 历史数据里可能残留 verifier 角色名，统一归一到 worker，避免派发出无人认领的角色
  return 'worker';
}

const COMMON_WORKER_TOOLS = [
  'aegis_record_asset',
  'aegis_record_credential',
  'aegis_stop_task',
  'aegis_read_evidence',
  'bash',
  'job_output',
  'job_list',
  'job_kill',
  'read',
  'grep',
  'glob',
  'write',
  'edit',
  'skill',
];

const BASE_ROLE_TOOLS = {
  lead: ['aegis_create_plan', 'aegis_update_plan', 'aegis_dispatch_plan', 'aegis_read_evidence', 'bash', 'read', 'grep', 'glob', 'write', 'edit', 'skill'],
  worker: COMMON_WORKER_TOOLS,
};

function resolveRealWithMissingTail(targetPath) {
  let cur = path.resolve(targetPath);
  const tail = [];
  while (!fs.existsSync(cur)) {
    const parent = path.dirname(cur);
    if (parent === cur) return path.resolve(targetPath);
    tail.unshift(path.basename(cur));
    cur = parent;
  }
  return path.join(fs.realpathSync(cur), ...tail);
}

/** 校验工兵 write/edit 写入路径仅限当前 Run 的 work/ 目录或 /tmp、/var/tmp 临时区，严禁触碰仓库源码与 runs 状态库 */
export function isAllowedScratchWritePath(rawPath, { aegisRoot, workDir, cwd = process.cwd() } = {}) {
  if (!rawPath || typeof rawPath !== 'string') return false;
  const resolved = resolveRealWithMissingTail(path.resolve(cwd, rawPath));
  if (workDir) {
    const realWork = resolveRealWithMissingTail(path.resolve(cwd, workDir));
    if (resolved.startsWith(realWork + path.sep)) return true;
  }
  const realRoot = aegisRoot ? resolveRealWithMissingTail(aegisRoot) : null;
  if (realRoot && (resolved === realRoot || resolved.startsWith(realRoot + path.sep))) return false;
  const tmpRoots = ['/tmp', '/var/tmp'].map((d) => (fs.existsSync(d) ? fs.realpathSync(d) : d));
  return tmpRoots.some((root) => resolved.startsWith(root + path.sep));
}

/**
 * 角色工具白名单：所有细分执行工兵均统一归一化为 worker。
 * 通过 Proxy 自动适配历史别名，杜绝在核心配置中堆砌虚饰角色。
 */
export const ROLE_ALLOWED_TOOLS = new Proxy(BASE_ROLE_TOOLS, {
  get(target, prop) {
    if (typeof prop === 'string' && prop in target) return target[prop];
    if (typeof prop === 'string') {
      const norm = normalizeRole(prop);
      return target[norm] || target.worker;
    }
    return target[prop];
  },
});

export function loadPrompt(relPath, fallback = '') {
  try {
    const fullPath = path.join(__dirname, 'prompts', relPath);
    if (fs.existsSync(fullPath)) return fs.readFileSync(fullPath, 'utf8').trim();
  } catch {}
  return fallback;
}

export function getRolePrompt(role) {
  const norm = normalizeRole(role);
  if (norm === 'lead') {
    return loadPrompt('lead.md', '你是负责战术规划与调度的 Lead。');
  }
  return loadPrompt('roles/worker.md', '你是通用安全测试执行工兵 (Worker)。');
}

export function getWorkerWrapupPrompt() {
  return loadPrompt(
    'roles/worker-wrapup.md',
    '你当前执行的意图已达到 10 分钟时间预算上限，已被系统软中断。你仅剩最后 40 秒收尾窗口，严禁再调 bash 或 read_evidence，请立即调用 aegis_stop_task(taskId, evidenceId, summary, status: "INTERRUPTED") 客观陈述中断现场退出（若有未入库新凭据/资产可先随手登记）。'
  );
}
