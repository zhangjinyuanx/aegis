# Aegis 独立网页控制台插件 (@aegis/dsh-plugin-console)

基于 DeepSeek Harness 独立 Web GUI 服务的 Aegis 状态可视化与双向控制插件。

---

## 一、插件架构图

```mermaid
flowchart TD
    Client["浏览器前端 UI / 独立桌面端\n(client.js Vue/React 组件)"] <--> HttpServer["DSH Web 服务引擎\n(ctx.webServer /aegis-api/*)"]
    
    subgraph ConsoleBackend ["aegis-console 后端路由"]
        HttpServer --> Router{"URL 前缀分发器"}
        Router -->|GET /state| StateApi["实时状态接口\n(任务板、证据黑板、阶段 S1-S6、Token 计费)"]
        Router -->|POST /action| ActionApi["主流程动作派发\n(start, pause, steer, report, distill)"]
        Router -->|GET /evidence| EvApi["证据原件流式传输\n(返回 E# 原始日志内容)"]
        Router -->|GET /report| ReportApi["报告查看接口\n(读取并渲染 runs/.../report.md)"]
    end
    
    subgraph DataStore ["底层数据持久化"]
        StateApi <--> Store["AegisStateStore 内存实例\n(state.json / blackboard.jsonl)"]
        ActionApi --> RuntimeActions["runtime.actions 执行动作"]
        EvApi <--> EvDisk["磁盘原件目录 (runs/.../evidence/)"]
        ReportApi <--> ReportFile["交付报告 (runs/.../report.md)"]
    end
```

---

## 二、核心接口

- `GET /aegis-api/state`：获取当前演练进度、任务状态、证据清单与度量数据；
- `POST /aegis-api/action`：控制工作流运行、暂停、人工介入（Steer）、终审出报告；
- `GET /aegis-api/evidence?id=E1`：读取并展示指定编号的磁盘证据原件；
- `GET /aegis-api/report`：查看当前演练生成的 Markdown 报告全文。

---

## 三、文件结构

- `index.mjs`：插件声明、Web 服务路由注册与数据处理
- `client.js`：前端仪表盘、任务泳道与证据卡片界面
- `cordis.patch.yml`：Harness 挂载配置

