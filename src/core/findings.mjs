/**
 * 漏洞特征侦测 (Exploitable-traits detection)
 *
 * 用途只有一个：判断某个任务的证据里，是否已经出现了"这大概率是个可报的漏洞"的客观特征。
 * 它不做判定、不写 finding、不拦截任何流程——只在工兵没交 findingTitle 时记一笔待补录，
 * 避免"洞做出来了但战果清单是空的"这种静默遗漏。
 *
 * 刻意只认协议层的结构特征（越权对象、路径回显、凭据外泄），
 * 不认任何具体靶场的字符串、文件名或路径——那是作弊。
 */

// 越权/信息泄露类响应结构：返回了本不属于当前身份的对象集合或他人敏感字段
const STRUCTURAL_TRAITS = [
  // 响应体里出现了带身份归属属性的对象数组（典型的 IDOR / 横向越权回显）
  /"(?:owner|ownerId|user|userId|account|accountId|belongs_to|uid)"\s*:\s*(?:"[^"]+"|\d+)/i,
  // 凭据类敏感字段外泄
  /"(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|session|authorization)"\s*:\s*"[^"]{3,}"/i,
  // 路径穿越的标志：响应里回显了绝对系统路径或明文 passwd 结构
  /root:.*:0:0:/,
  /\/(?:etc|proc|var|home|root)\/[a-z0-9_.-]+\//i,
];

// 响应状态与长度都正常、但内容明显是他人数据时，光看结构可能不够；
// 这里额外要求响应不是空壳，避免把空文档误判成泄露
function hasSubstance(text) {
  return typeof text === 'string' && text.length > 40;
}

/**
 * @param {string} raw 证据文件原始内容
 * @returns {boolean} 是否具备可被利用漏洞的客观特征
 */
export function looksExploitable(raw) {
  if (!hasSubstance(raw)) return false;

  // 只检查响应体部分，跳过命令行与时间戳头部，避免命令里带的 /etc/ 之类误报
  const body = raw.includes('\n\n') ? raw.slice(raw.indexOf('\n\n') + 2) : raw;

  for (const re of STRUCTURAL_TRAITS) {
    if (re.test(body)) return true;
  }

  // 穿越类：命令里真的有 ../ 且响应里出现了系统文件特征，才算
  if (/\.\.\//.test(raw) && /\b(?:root|daemon|bin|nobody):[x*!:]/m.test(body)) return true;

  return false;
}
