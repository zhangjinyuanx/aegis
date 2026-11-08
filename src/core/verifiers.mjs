/**
 * 外部复核器插槽 (External Verifier Slot)
 *
 * 主流程内置的复核只有确定性那一层：证据在盘、hash 一致、请求能重放。
 * "这个洞值不值得报、严重性排得对不对"属于价值判断，必须由模型做——
 * 但它不是准出的必要条件，因此做成可插拔的：插件注册进来就跑，
 * 没注册就整条流程照常独立运行。
 *
 * 约定复核器是纯读的：它可以产出证据，但不许改任务状态、不许写 finding。
 * 准出与状态迁移只发生在 gates.verifyAcceptance，避免出现第二个判定点。
 */

const registry = [];

/**
 * 注册一个外部复核器。
 * @param {object} verifier
 * @param {string} verifier.name   唯一名称，重复注册会覆盖旧实现
 * @param {(task:object)=>boolean} [verifier.applies]  挑哪些步骤接入，缺省为全部
 * @param {(ctx:{task:object, evidence:object[], store:object})=>Promise<{accepted:boolean, note?:string, evidenceId?:string}>} verifier.verify
 */
export function registerVerifier({ name, applies, verify }) {
  if (!name || typeof verify !== 'function') {
    throw new Error('registerVerifier 需要 name 与 verify 函数');
  }
  const existing = registry.findIndex((v) => v.name === name);
  const entry = { name, applies: typeof applies === 'function' ? applies : () => true, verify };
  if (existing >= 0) registry[existing] = entry;
  else registry.push(entry);
  return entry;
}

/** 卸载复核器；返回是否真的移除了。 */
export function unregisterVerifier(name) {
  const i = registry.findIndex((v) => v.name === name);
  if (i < 0) return false;
  registry.splice(i, 1);
  return true;
}

export function listVerifiers() {
  return registry.map((v) => v.name);
}

export function hasExternalVerifiers() {
  return registry.length > 0;
}

/**
 * 对单个任务跑一遍所有命中的外部复核器。
 * 任一复核器明确驳回即视为整体不通过；复核器自身抛异常按不通过处理，
 * 不能让它变成"没结论 = 自动放行"。
 */
export async function runExternalVerifiers(store, task) {
  const hits = registry.filter((v) => {
    try {
      return v.applies(task);
    } catch {
      return false;
    }
  });
  if (!hits.length) return [];

  const evidence = (task.outputEvidenceIds || [])
    .map((id) => store.getEvidence(id))
    .filter(Boolean);

  const results = [];
  for (const v of hits) {
    try {
      const r = await v.verify({ task, evidence, store });
      results.push({
        kind: `model:${v.name}`,
        accepted: Boolean(r?.accepted),
        note: r?.note || '',
        evidenceId: r?.evidenceId || null,
      });
    } catch (err) {
      results.push({ kind: `model:${v.name}`, accepted: false, note: `复核器异常: ${err?.message || err}` });
    }
  }
  return results;
}
