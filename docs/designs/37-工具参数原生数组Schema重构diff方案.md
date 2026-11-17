# 37. 工具参数原生数组 Schema 重构方案（`*Json` 字符串 → 原生 `type: 'array'` Diff 草案）

> **状态**：已实施并通过 `npm test`（36/36 全过）与 `defineTool` 真实 Schema 编译校验（待 Web 界面跑一轮真靶机验证）。  
> **动机**：消除模型侧“在 JSON 工具参数字符串中二次转义引号/正则”导致的解析故障，直接接入 [`@deepseek-ai/dsh-tools`](../../node_modules/@deepseek-ai/dsh-tools/lib/index.js) 的原生递归 Schema 前置校验（`ToolArgsError`），并彻底删除 `handlers.mjs` 中的 `parseJsonArray`。

---

## 1. 约束依据（来自 `@deepseek-ai/dsh-tools` 源码实证）

1. `defineTool` 内部通过 `parameterSchemaSpecToJsonSchema` + `validateJsonSchemaValue` 对入参自动做严格递归校验，不合法参数在进入 `execute` 前直接抛出 `ToolArgsError`。
2. `type: 'array'` 支持搭配 `items` 校验；当 `items` 为 `type: 'object'` 时，DSH 编译器强要求显式声明 `additionalProperties: false`（或 `true`）。
3. `type: 'string'` 支持 `enum` 约束；属性默认可选，显式写 `required: true` 才会纳入 Schema 的 `required` 列表。

---

## 2. 源码拟改 Diff

### 2.1 [`plugins/aegis-orchestrator/tools/definitions.mjs`](../../plugins/aegis-orchestrator/tools/definitions.mjs)

```diff
   [
     'aegis_create_plan',
     '建图/扩图工具（只写入全新节点并解算依赖，绝不自动派发工兵）：初始化目标范围并批量创建全新任务节点；已存在的 id 会被跳过不覆盖',
     {
       targetUrl: { type: 'string', description: '从用户自然语言中提取的目标地址（支持 IP、端口、域名或 URL；首次规划必填，后续扩图可省略复用当前 Run 目标）' },
       goalSummary: { type: 'string', description: '可选：自然语言任务目标简述' },
-      tasksJson: {
-        type: 'string',
-        description: '必填：JSON 数组字符串，每项 {"id":"T1","title":"任务标题","role":"worker","dependsOn":[],"guidance":"战术指引"}；只建新节点不自动派发，需随后调用 aegis_dispatch_plan 发车',
-      },
+      tasks: {
+        type: 'array',
+        required: true,
+        description: '必填：要创建的新任务节点列表（只建新节点不自动派发，需随后调用 aegis_dispatch_plan 发车）',
+        items: {
+          type: 'object',
+          additionalProperties: false,
+          properties: {
+            id: { type: 'string', required: true, description: '任务编号，如 T1、T1B' },
+            title: { type: 'string', required: true, description: '简明单一意图标题' },
+            role: { type: 'string', description: '可选，默认 worker' },
+            dependsOn: { type: 'array', items: { type: 'string' }, description: '前置依赖任务 ID 列表' },
+            guidance: { type: 'string', description: '针对性战术指引与约束' },
+          },
+        },
+      },
     },
     'aegis_create_plan',
   ],
   [
     'aegis_update_plan',
     '改图/改绑/废止工具（只修订未运行的 WAITING_DEPS 或 READY 节点，绝不自动派发）：可更新指引/依赖/标题/角色，或传 status="UNVERIFIED" 废止废弃分支',
     {
-      tasksJson: {
-        type: 'string',
-        description: '必填：JSON 数组字符串，每项 {"id":"T2","title?":"标题","role?":"worker","dependsOn?":["T1B"],"guidance?":"新战术指引","status?":"UNVERIFIED"}；RUNNING/VERIFIED/UNVERIFIED 节点只读不可改',
-      },
+      tasks: {
+        type: 'array',
+        required: true,
+        description: '必填：要修订的任务列表（仅可改 WAITING_DEPS / READY 节点；RUNNING/VERIFIED/UNVERIFIED 只读不可改）',
+        items: {
+          type: 'object',
+          additionalProperties: false,
+          properties: {
+            id: { type: 'string', required: true, description: '已有任务编号，如 T2' },
+            title: { type: 'string', description: '可选：新标题' },
+            role: { type: 'string', description: '可选：新角色' },
+            dependsOn: { type: 'array', items: { type: 'string' }, description: '可选：重绑后的前置依赖任务 ID 列表' },
+            guidance: { type: 'string', description: '可选：更新后的战术指引' },
+            status: { type: 'string', enum: ['UNVERIFIED'], description: '可选：传 UNVERIFIED 表示主控废止该分支' },
+            reason: { type: 'string', description: '可选：废止原因简述' },
+          },
+        },
+      },
     },
     'aegis_update_plan',
   ],
   [
     'aegis_dispatch_plan',
     '显式点名发车工具：Lead 审阅黑板/战报后主动派发指定的一个或多个 READY 任务；仅允许处于 READY 的节点启动，WAITING_DEPS 与终态节点一律拒绝',
     {
-      taskIdsJson: {
-        type: 'string',
-        description: '必填：要立即派发执行的任务 ID 列表 JSON 数组字符串，如 ["T1","T2"]',
-      },
+      taskIds: {
+        type: 'array',
+        required: true,
+        items: { type: 'string' },
+        description: '必填：要立即派发执行的 READY 任务 ID 列表，如 ["T1", "T2"]',
+      },
     },
     'aegis_dispatch_plan',
   ],
   [
     'aegis_stop_task',
     '停止当前意图攻坚，封存执行现场与阶段性实证，解除依赖锁并解锁下游协同任务（严禁在被中断时仓促否定资产或臆造结论）',
     {
       taskId: { type: 'string', required: true, description: '任务编号，如 T1' },
-      status: { type: 'string', description: '停机类型：COMPLETED（意图探透正常完工）或 INTERRUPTED（超时/受阻现场封存，未下终局定论）' },
+      status: { type: 'string', required: true, enum: ['COMPLETED', 'INTERRUPTED'], description: '停机类型：COMPLETED（意图探透正常完工）或 INTERRUPTED（超时/受阻现场封存，未下终局定论）' },
       summary: { type: 'string', description: '简短分析与结论（<=100字：点明依据的关键实证编号 [E#] 及分析结论；严禁出现命令行、参数细节或未做事项套话；INTERRUPTED 时仅陈述已实证进展与卡点）' },
       evidenceId: { type: 'string', description: '本次任务认领的核心实证编号（如终端回显提示的 E1）' },
       explanation: { type: 'string', description: '对所认领实证的极简动作说明（<=30字：只说明该证据做了什么操作，不贴命令原文，如"ffuf 扫描根路径常见字典"）' },
-      discoveredEndpointsJson: {
-        type: 'string',
-        description: '可选：本次任务探明的端点列表 JSON 数组字符串，如 [{"path":"/login","method":"POST","statusCode":200}]',
-      },
+      discoveredEndpoints: {
+        type: 'array',
+        description: '可选：本次任务探明的端点列表',
+        items: {
+          type: 'object',
+          additionalProperties: false,
+          properties: {
+            path: { type: 'string', required: true, description: '端点路径，如 /api/login' },
+            method: { type: 'string', description: 'HTTP 方法，默认 GET' },
+            statusCode: { type: 'integer', description: 'HTTP 响应状态码' },
+            summary: { type: 'string', description: '端点能力或响应摘要' },
+          },
+        },
+      },
       findingTitle: { type: 'string', description: '漏洞结论标题。凡是复现/验证出可利用漏洞或越权、未授权访问、信息泄露的任务必须填写，否则该任务的工作不算产出。只有纯侦察、探测类任务确认目标无漏洞时才留空' },
-      severity: { type: 'string', description: '发现漏洞时必填：CRITICAL / HIGH / MEDIUM / LOW' },
+      severity: { type: 'string', enum: ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'], description: '发现漏洞时必填：CRITICAL / HIGH / MEDIUM / LOW' },
       ...
```

> 注：`additionalProperties: false` 开启后，入参对象若出现旧别名 `subject` 将被 DSH `validateArgs` 直接拒绝；`handlers.mjs` 中的 `t.title || t.subject` 可一并去掉 `t.subject`。

---

### 2.2 [`plugins/aegis-orchestrator/tools/handlers.mjs`](../../plugins/aegis-orchestrator/tools/handlers.mjs)

```diff
-  const parseJsonArray = (raw, label) => {
-    if (Array.isArray(raw)) return raw;
-    if (typeof raw === 'string') {
-      try {
-        const parsed = JSON.parse(raw);
-        if (Array.isArray(parsed)) return parsed;
-      } catch (e) {
-        throw new Error(`${label} 格式错误，需为合法 JSON 数组: ${e.message}`);
-      }
-    }
-    if (raw === undefined || raw === null || raw === '') return [];
-    throw new Error(`${label} 格式错误，需为合法 JSON 数组`);
-  };
-
   const listStatusIds = (store) => ({
```

```diff
     async aegis_create_plan(args = {}, exec = null) {
       ...
-      const parsedTasks = parseJsonArray(args.tasksJson, 'tasksJson');
-      if (!parsedTasks.length) {
-        throw new Error('AEGIS_PLAN_EMPTY: tasksJson 不能为空，必须按目标自主拆解出真实任务拓扑');
+      const parsedTasks = Array.isArray(args.tasks) ? args.tasks : [];
+      if (!parsedTasks.length) {
+        throw new Error('AEGIS_PLAN_EMPTY: tasks 不能为空，必须按目标自主拆解出真实任务拓扑');
       }
       ...
         const taskObj = store.upsertTask({
           id,
-          title: t.title || t.subject || '未命名任务',
+          title: String(t.title || '').trim() || '未命名任务',
           guidance: t.guidance !== undefined ? String(t.guidance) : '',
           role: t.role ? String(t.role) : 'worker',
           dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn : [],
         });
```

```diff
     async aegis_update_plan(args = {}, exec = null) {
       const store = requireStore(exec);
-      const parsedTasks = parseJsonArray(args.tasksJson, 'tasksJson');
-      if (!parsedTasks.length) {
-        throw new Error('AEGIS_PLAN_EMPTY: tasksJson 不能为空，请至少提供 1 个待修订的任务节点');
+      const parsedTasks = Array.isArray(args.tasks) ? args.tasks : [];
+      if (!parsedTasks.length) {
+        throw new Error('AEGIS_PLAN_EMPTY: tasks 不能为空，请至少提供 1 个待修订的任务节点');
       }
       ...
         const taskObj = store.upsertTask({
           id,
-          title: t.title || t.subject || existing.title,
+          title: t.title || existing.title,
           guidance: t.guidance !== undefined ? String(t.guidance) : (existing.guidance || ''),
           ...
```

```diff
     async aegis_dispatch_plan(args = {}, exec = null) {
       const store = requireStore(exec);
-      const taskIds = parseJsonArray(args.taskIdsJson ?? args.taskIds, 'taskIdsJson')
+      const taskIds = (Array.isArray(args.taskIds) ? args.taskIds : [])
         .map((id) => String(id || '').trim())
         .filter(Boolean);
       if (!taskIds.length) {
-        throw new Error('AEGIS_DISPATCH_EMPTY: taskIdsJson 不能为空，请明确指定要派发的就绪任务 ID 列表');
+        throw new Error('AEGIS_DISPATCH_EMPTY: taskIds 不能为空，请明确指定要派发的就绪任务 ID 列表');
       }
```

```diff
     async aegis_stop_task(args = {}, exec = null) {
       ...
       const evidenceId = String(args.evidenceId || '').trim();
-      const discoveredEndpoints = parseJsonArray(args.discoveredEndpointsJson, 'discoveredEndpointsJson');
+      const discoveredEndpoints = Array.isArray(args.discoveredEndpoints) ? args.discoveredEndpoints : [];
```

---

### 2.3 [`plugins/aegis-orchestrator/prompts/lead.md`](../../plugins/aegis-orchestrator/prompts/lead.md)

```diff
-  3. **显式点名发车 (`aegis_dispatch_plan`)**：审阅黑板/战报并确认 `guidance` 完备后，传 `taskIdsJson: '["T1","T2"]'` 显式启动指定 `READY` 节点。
+  3. **显式点名发车 (`aegis_dispatch_plan`)**：审阅黑板/战报并确认 `guidance` 完备后，传 `taskIds: ["T1", "T2"]` 显式启动指定 `READY` 节点。
```

---

## 3. 联动测试调整清单（不改逻辑，仅同步入参字段名）

以下 5 个测试文件中的 `tasksJson` → `tasks`、`taskIdsJson` → `taskIds`（同时将原 `JSON.stringify(['T1', 'T2'])` 直接简化为 `['T1', 'T2']`）：
1. [`tests/root-session-plan.test.mjs`](../../tests/root-session-plan.test.mjs)（L67、L79、L85、L93、L116、L141）
2. [`tests/targeted-dispatch.test.mjs`](../../tests/targeted-dispatch.test.mjs)（L57、L68、L74、L80、L94、L99、L123、L132、L191、L204）
3. [`tests/async-mailbox-event.test.mjs`](../../tests/async-mailbox-event.test.mjs)（L99、L108、L177、L182）
4. [`tests/lab-target-e2e.test.mjs`](../../tests/lab-target-e2e.test.mjs)（L44、L146）
5. [`tests/run-lifecycle-and-report.test.mjs`](../../tests/run-lifecycle-and-report.test.mjs)（L139、L142、L246、L267、L270、L273、L305、L308）

并可在 [`tests/dispatch-contract.test.mjs`](../../tests/dispatch-contract.test.mjs) 增加 1 条契约用例：把 `TOOL_DEFINITIONS` 经过真实的 `defineTool` 编译，验证无 Schema 语法错误且错误类型入参（如 `tasks` 中缺 `title` 或传字符串）会触发 `ToolArgsError`。

---

## 4. 实施后验证要求

1. 跑通 `timeout 30 npm test`；
2. 跑 `npm run web` 在界面启动一轮真靶场演练，观察 `aegis_create_plan` / `aegis_update_plan` / `aegis_dispatch_plan` 与 `aegis_stop_task` 在真实模型下的工具调用是否全程零 `INVALID_ARGS`。

