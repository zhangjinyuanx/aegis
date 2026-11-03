/**
 * Aegis 取证与门禁工具定义元数据 (Schemas & Descriptions)
 */
export const TOOL_DEFINITIONS = [
  [
    'aegis_plan_tasks',
    '根据用户的自然语言安全任务目标，动态拆解任务依赖图 (T1..Tn) 并通过 Aegis 准入门禁审查',
    {
      targetUrl: { type: 'string', description: '从用户自然语言中提取的目标地址，如 http://192.168.98.129' },
      goalSummary: { type: 'string', description: '自然语言任务目标简述' },
      tasksJson: {
        type: 'string',
        description: 'JSON 数组字符串，每项格式为 {"id":"T1","title":"任务标题","role":"discovery-worker","dependsOn":[]}',
      },
    },
    'aegis_plan_tasks',
  ],
  [
    'aegis_exec',
    '在 Aegis 二级命令与参数白名单监管下执行取证命令（如 curl / grep / base64 / node），并将原始输出自动落盘为带 SHA-256 的 E# 证据文件',
    {
      taskId: { type: 'string', description: '当前执行的任务编号，如 T1' },
      command: { type: 'string', description: '要执行的单条命令（不要含 ; | && 等拼接符，文件请保存到 /tmp/）' },
      summary: { type: 'string', description: '本次命令取证目的简述' },
    },
    'aegis_exec',
  ],
  [
    'aegis_complete_task',
    '提交任务结论与引用的 E# 证据编号，触发 Aegis 准出门禁与 Verifier 独立哈希复核，解锁下游依赖任务并更新安全报告',
    {
      taskId: { type: 'string', description: '任务编号，如 T1' },
      summary: { type: 'string', description: '任务执行结论（必须包含 [E#] 引用）' },
      evidenceId: { type: 'string', description: '绑定的证据编号，如 E1' },
      findingTitle: { type: 'string', description: '可选：若确认发现高价值线索/漏洞，填写结论标题以记录为 F#' },
      severity: { type: 'string', description: '可选：HIGH / MEDIUM / LOW' },
      hypothesis: { type: 'string', description: '可选：若存在需后续验证的假设，填写假设内容以记录为 H#' },
    },
    'aegis_complete_task',
  ],
  [
    'aegis_http_inspect',
    '对授权本地靶场发起真实 HTTP 请求并落盘 E# 报文原件',
    { path: { type: 'string' }, taskId: { type: 'string' } },
    'aegis_http_inspect',
  ],
  [
    'aegis_log_inspect',
    '读取靶场入侵访问日志提取未鉴权遍历记录并落盘 E# 原件',
    { taskId: { type: 'string' } },
    'aegis_log_inspect',
  ],
  [
    'aegis_verify_claim',
    '独立复核上游 E# 磁盘原件并重放 HTTP 验证（不存在则驳回）',
    { evidenceId: { type: 'string', required: true }, taskId: { type: 'string' } },
    'aegis_verify_claim',
  ],
  [
    'aegis_distill_knowledge',
    '根据已核验的漏洞结论(F#)与证据原件(E#)执行自进化知识蒸馏，生成去靶机化的通用实战 Playbook 候选并落盘',
    {
      focusArea: { type: 'string', description: '可选：重点提炼方向，如 web-api-security 或 log-forensics' },
      autoPromote: { type: 'boolean', description: '可选：是否在门禁核验后直接晋升至技能库' },
    },
    'aegis_distill_knowledge',
  ],
];

