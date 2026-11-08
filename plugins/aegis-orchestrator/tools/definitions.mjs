/**
 * Aegis 取证与门禁工具定义元数据 (Schemas & Descriptions)
 */
export const TOOL_DEFINITIONS = [
  [
    'aegis_plan_tasks',
    '根据用户的自然语言安全任务目标，动态拆解任务依赖图 (T1..Tn) 并通过 Aegis 准入门禁审查',
    {
      targetUrl: { type: 'string', description: '从用户自然语言中提取的目标地址（形如 http://<host>:<port>）' },
      goalSummary: { type: 'string', description: '自然语言任务目标简述' },
      tasksJson: {
        type: 'string',
        description: 'JSON 数组字符串，每项格式为 {"id":"T1","title":"任务标题","role":"worker","dependsOn":[],"guidance":"战术指引"}',
      },
      autoDispatch: { type: 'boolean', description: '可选：规划完成后是否立即自动派发首波就绪 (READY) 工兵，默认 false' },
    },
    'aegis_plan_tasks',
  ],
  [
    'aegis_exec',
    '在 Aegis 二级命令与参数白名单监管下执行取证命令（如 curl / grep / base64 / node），并将原始输出落盘为 E# 证据文件',
    {
      taskId: { type: 'string', description: '当前执行的任务编号，如 T1' },
      command: { type: 'string', description: '要执行的单条命令（不要含 ; | && 等拼接符，文件请保存到 /tmp/）' },
      summary: { type: 'string', description: '本次命令取证目的简述' },
    },
    'aegis_exec',
  ],
  [
    'aegis_complete_task',
    '提交任务结论、认领核心实证编号与已探明端点，解除依赖锁并解锁下游协同任务',
    {
      taskId: { type: 'string', description: '任务编号，如 T1' },
      summary: { type: 'string', description: '任务执行结论与技术分析' },
      evidenceId: { type: 'string', description: '本次任务认领的核心实证编号（如终端回显提示的 E1）' },
      explanation: { type: 'string', description: '对核心实证的语义说明（如该证据第几行证明了结论）' },
      discoveredEndpointsJson: {
        type: 'string',
        description: '可选：本次任务探明的端点列表 JSON 数组字符串，如 [{"path":"/login","method":"POST","statusCode":200}]',
      },
      findingTitle: { type: 'string', description: '漏洞结论标题。凡是复现/验证出可利用漏洞或越权、未授权访问、信息泄露的任务必须填写，否则该任务的工作不算产出。只有纯侦察、探测类任务确认目标无漏洞时才留空' },
      severity: { type: 'string', description: '发现漏洞时必填：CRITICAL / HIGH / MEDIUM / LOW' },
      reproductionCommand: { type: 'string', description: '确定性漏洞复现命令行（PoC/Oracle）' },
      hypothesis: { type: 'string', description: '可选：若存在需后续验证的假设，填写假设内容以记录为 H#' },
      findingPending: { type: 'boolean', description: '仅在任务属于"验证某漏洞是否存在、但本次确认不存在"时填 true，声明已核查且无发现。侦察类任务不要填此项也不要填 findingTitle' },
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
    '按给定模式检索服务端访问日志并把原始日志落盘为 E# 原件（只返回匹配结果，不替调用方下结论）',
    { pattern: { type: 'string', required: true, description: '要检索的日志模式，如 user=null 或 /api/orders/' }, taskId: { type: 'string' } },
    'aegis_log_inspect',
  ],
  [
    'aegis_verify_claim',
    '独立复核上游 E# 磁盘原件并重放 HTTP 验证（不存在则驳回）',
    { evidenceId: { type: 'string', required: true }, taskId: { type: 'string' } },
    'aegis_verify_claim',
  ],
  [
    'aegis_record_asset',
    '将新发现的主机、端口、协议或 Web 服务沉淀到全局资产图 (Asset Graph) 并同步更新 blackboard.md',
    {
      host: { type: 'string', description: '主机 IP 或域名，如 192.168.98.130' },
      port: { type: 'number', description: '开放端口号，如 80, 21, 3306' },
      protocol: { type: 'string', description: '协议，如 tcp, udp, http' },
      service: { type: 'string', description: '识别出的服务名称，如 http, ssh, mysql' },
      banner: { type: 'string', description: '服务指纹或版本，如 Apache 2.2.8' },
      state: { type: 'string', description: '状态：DISCOVERED / TESTING / PWNED' },
      tags: { type: 'string', description: '标签，如 web,cms,wordpress' },
    },
    'aegis_record_asset',
  ],
  [
    'aegis_record_credential',
    '将攻坚过程中提取到的密码、Hash、Token 或私钥沉淀到凭据池并同步更新 blackboard.md',
    {
      username: { type: 'string', description: '用户名或账号，如 root, admin' },
      password: { type: 'string', description: '密码明文、Hash 或密钥' },
      credentialType: { type: 'string', description: '凭据类型：PASSWORD / HASH / KEY / TOKEN' },
      sourceAsset: { type: 'string', description: '捕获该凭据的资产来源，如 192.168.98.130:80' },
      usableOn: { type: 'string', description: '推荐利用的目标服务或端口，如 3306, ssh, sudo' },
    },
    'aegis_record_credential',
  ],
  [
    'aegis_dispatch_ready',
    '将任务依赖图中当前所有就绪 (READY) 的任务派发给真实 Worker 工兵子智能体执行，并在其提交 E# 实证后自动推进双图与验收门禁',
    {
      maxTasks: { type: 'number', description: '可选：本次最多派发的就绪任务数，默认全部就绪任务' },
    },
    'aegis_dispatch_ready',
  ],
  [
    'aegis_dispatch_task',
    '显式派发指定编号 (taskId) 的就绪任务给工兵子智能体执行，支持携带即时战略指引，并在其提交 E# 实证后自动推进双图与门禁',
    {
      taskId: { type: 'string', required: true, description: '要派发的任务唯一编号，如 T1 或 T2' },
      extraGuidance: { type: 'string', description: '可选：主控智能体本次追加的即时战术指令与排查侧重' },
    },
    'aegis_dispatch_task',
  ],
];

