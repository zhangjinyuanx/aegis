/**
 * Aegis 取证与门禁工具定义元数据 (Schemas & Descriptions)
 */
export const TOOL_DEFINITIONS = [
  [
    'aegis_plan_tasks',
    '唯一任务图编排与精准派发工具：新增节点、更新未运行节点 (WAITING_DEPS/READY) 的指引与依赖、传 status="UNVERIFIED" 废止旧链，并自动派发本次提交中处于 READY 的工兵',
    {
      targetUrl: { type: 'string', description: '从用户自然语言中提取的目标地址（支持 IP、端口、域名或 URL，如 192.168.1.100 或 http://...）' },
      goalSummary: { type: 'string', description: '自然语言任务目标简述' },
      tasksJson: {
        type: 'string',
        description: 'JSON 数组字符串，每项格式为 {"id":"T1","title":"任务标题","role":"worker","dependsOn":[],"guidance":"战术指引"}；对未执行的 WAITING_DEPS/READY 节点传同 id 可更新 guidance/dependsOn 并派发，或传 "status":"UNVERIFIED" 作废旧枝；已跑完节点只读，改道请新建 T#B',
      },
      autoDispatch: { type: 'boolean', description: '可选：是否自动派发本次点名且就绪的工兵，默认 true' },
    },
    'aegis_plan_tasks',
  ],
  [
    'aegis_stop_task',
    '停止当前意图攻坚，封存执行现场与阶段性实证，解除依赖锁并解锁下游协同任务（严禁在被中断时仓促否定资产或臆造结论）',
    {
      taskId: { type: 'string', description: '任务编号，如 T1' },
      status: { type: 'string', description: '停机类型：COMPLETED（意图探透正常完工）或 INTERRUPTED（超时/受阻现场封存，未下终局定论）' },
      summary: { type: 'string', description: '客观陈述已执行事实或中断现场（严禁在 INTERRUPTED 时凭猜测下结论）' },
      evidenceId: { type: 'string', description: '本次任务认领的核心实证编号（如终端回显提示的 E1）' },
      explanation: { type: 'string', description: '对核心实证的语义说明（如该证据第几行记录了事实）' },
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
    'aegis_stop_task',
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
    'aegis_read_evidence',
    '按编号直接读取当前运行的实证原文、实证/资产/凭据/黑板清单 (E/F/O/H/R/A/C)、任务实证清单 (T#) 或全局态势黑板，无需文件路径',
    {
      id: {
        type: 'string',
        required: true,
        description: '查询编号：实证 "E137"（原始输出）、任务 "T10"（名下 E# 清单）、单条记录 "F1"/"O2"/"H1"/"R3"/"CRED-1"、清单 "E"/"F"/"O"/"H"/"R"/"A"/"C"（或 ASSETS/CREDS），或 "BLACKBOARD"（全局态势）',
      },
      offset: {
        type: 'number',
        description: '可选：1-based 起始行号或列表起始序号（传负数如 -50 表示从末尾倒数读取）',
      },
      limit: {
        type: 'number',
        description: '可选：最多返回行数（文本默认 150，最大 500）或列表条目数（列表默认 50，最大 200）',
      },
      query: {
        type: 'string',
        description: '可选：不区分大小写关键词过滤（读取 E#/BLACKBOARD 时仅返回匹配行并保留原始行号；查列表时按关键词筛选条目）',
      },
    },
    'aegis_read_evidence',
  ],
];

