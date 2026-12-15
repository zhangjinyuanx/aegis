/**
 * Aegis 取证与门禁工具定义元数据 (Schemas & Descriptions)
 */
export const TOOL_DEFINITIONS = [
  [
    'aegis_create_plan',
    '首次开局建图工具（每个 Run 仅调用一次，绝不自动派发）：绑定目标 scope 并创建初始任务图；已有图后扩图/改绑/废止一律改用 aegis_update_plan',
    {
      targetUrl: { type: 'string', required: true, description: '必填：从用户自然语言中提取的目标地址（支持 IP、端口、域名或 URL）' },
      goalSummary: { type: 'string', description: '可选：自然语言任务目标简述（仅首次建图写入全局 scope）' },
      tasks: {
        type: 'array',
        required: true,
        description: '必填：初始任务节点列表（只建图不自动派发，需随后调用 aegis_dispatch_plan 发车）',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            id: { type: 'string', required: true, description: '任务编号，如 T1、T2' },
            title: { type: 'string', required: true, description: '简明单一意图标题' },
            role: { type: 'string', description: '可选，默认 worker' },
            dependsOn: { type: 'array', items: { type: 'string' }, description: '前置依赖任务 ID 列表' },
            guidance: { type: 'string', description: '针对性战术指引与约束' },
            timeoutMinutes: { type: 'number', description: '可选：单任务时间预算（分钟，默认 10；范围 2~30；常规任务不填，仅不可拆分长耗时操作才设）' },
          },
        },
      },
    },
    'aegis_create_plan',
  ],
  [
    'aegis_update_plan',
    '增量扩图/改图/废止工具（对当前 Plan 执行增、改、废，绝不自动派发）：新 id 直接新建（需提供 title），已有 WAITING_DEPS/READY 节点修订或传 status="UNVERIFIED" 废止；已执行/终态节点只读跳过',
    {
      tasks: {
        type: 'array',
        required: true,
        description: '必填：要新增、修订或废止的任务列表（可在一次调用中同时新建分支如 T1B 并改绑下游 dependsOn）',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            id: { type: 'string', required: true, description: '任务编号：新编号则扩图创建，已有未跑编号则更新' },
            title: { type: 'string', description: '新建节点时必填；修改已有节点时可选' },
            role: { type: 'string', description: '可选：默认/原角色 worker' },
            dependsOn: { type: 'array', items: { type: 'string' }, description: '可选：前置依赖任务 ID 列表（改绑后自动重算就绪态）' },
            guidance: { type: 'string', description: '可选：战术指引与约束' },
            status: { type: 'string', enum: ['UNVERIFIED'], description: '可选：对已有未跑节点传 UNVERIFIED 表示主控废止该分支' },
            reason: { type: 'string', description: '可选：废止原因简述' },
            timeoutMinutes: { type: 'number', description: '可选：单任务时间预算（分钟，默认 10；范围 2~30；常规任务不填，仅不可拆分长耗时操作才设）' },
          },
        },
      },
    },
    'aegis_update_plan',
  ],
  [
    'aegis_dispatch_plan',
    '显式点名发车工具：Lead 审阅黑板/战报后主动派发指定的一个或多个 READY 任务；仅允许处于 READY 的节点启动，WAITING_DEPS 与终态节点一律拒绝',
    {
      taskIds: {
        type: 'array',
        required: true,
        items: { type: 'string' },
        description: '必填：要立即派发执行的 READY 任务 ID 列表，如 ["T1", "T2"]',
      },
    },
    'aegis_dispatch_plan',
  ],
  [
    'aegis_stop_task',
    '停止当前意图攻坚，封存执行现场与阶段性实证，解除依赖锁并解锁下游协同任务（严禁在被中断时仓促否定资产或臆造结论）',
    {
      taskId: { type: 'string', required: true, description: '任务编号，如 T1' },
      status: { type: 'string', required: true, enum: ['COMPLETED', 'INTERRUPTED'], description: '停机类型：COMPLETED（意图探透正常完工）或 INTERRUPTED（超时/受阻现场封存，未下终局定论）' },
      summary: { type: 'string', description: '分析与交接结论（<=300字：普通聊天回复不会发送给 Lead，所有重要交接必须写在此处！点明关键 [E#] 及结论；若偶发发现未利用的新凭据/端口/路径，先调登记工具并在末尾单列"[新线索交接]: ..."；INTERRUPTED 时客观陈述已实证进展与卡点）' },
      evidenceId: { type: 'string', description: '本次任务认领的核心实证编号（如终端回显提示的 E1）' },
      explanation: { type: 'string', description: '对所认领实证的极简动作说明（<=30字：只说明该证据做了什么操作，不贴命令原文，如"ffuf 扫描根路径常见字典"）' },
      discoveredEndpoints: {
        type: 'array',
        description: '可选：本次任务探明的端点列表',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            path: { type: 'string', required: true, description: '端点路径，如 /api/login' },
            method: { type: 'string', description: 'HTTP 方法，默认 GET' },
            statusCode: { type: 'integer', description: 'HTTP 响应状态码' },
            summary: { type: 'string', description: '端点能力或响应摘要' },
          },
        },
      },
      findingTitle: { type: 'string', description: '漏洞结论标题。凡是复现/验证出可利用漏洞或越权、未授权访问、信息泄露的任务必须填写，否则该任务的工作不算产出。只有纯侦察、探测类任务确认目标无漏洞时才留空' },
      severity: { type: 'string', enum: ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'], description: '发现漏洞时必填：CRITICAL / HIGH / MEDIUM / LOW' },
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
  [
    'aegis_script',
    '脚本资产台账增删改查工具（管理存放于 work/ 下的 PoC 与渗透辅助脚本路径记录并同步黑板，主/子智能体均可用；物理脚本文件仍用 write/edit/read 读写）',
    {
      action: {
        type: 'string',
        required: true,
        enum: ['list', 'get', 'upsert', 'delete'],
        description: '操作类型：list（查全部）、get（按名查单条）、upsert（单条或批量新增/修改）、delete（删除台账记录）',
      },
      name: {
        type: 'string',
        description: '脚本在 work/ 下的路径，如 work/poc_grafana.py（get / delete 时必填）',
      },
      scripts: {
        type: 'array',
        description: 'upsert 时必填：要新增或修改的脚本列表（单条或批量）；首次新增需提供 name/purpose/usage，修改已存在脚本时未填字段保留原值',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            name: { type: 'string', required: true, description: '脚本在 work/ 下的路径，如 work/poc_grafana.py' },
            purpose: { type: 'string', description: '一句话用途（首次新增必填；修改时可省略以保留原值）' },
            usage: { type: 'string', description: '极简运行示例，如 python3 work/poc_grafana.py http://<HOST>:3000（首次新增必填；修改时可省略以保留原值）' },
          },
        },
      },
    },
    'aegis_script',
  ],
  [
    'aegis_finish_run',
    '结束本次演练攻坚：检查运行中任务、停止演练计时、按需批量复跑 work/poc_*.py（仅存在 PoC 时执行）、预导出轨迹与任务总览，并返回终审战报与自学习收尾指引（仅 Lead 全部闭环后调用）',
    {
      timeout: {
        type: 'number',
        description: '可选：单条 PoC 超时秒数（默认 60，范围 1~300）',
      },
      force: {
        type: 'boolean',
        description: '可选：存在 RUNNING 任务时是否强制停表收尾（默认 false）',
      },
    },
    'aegis_finish_run',
  ],
];

