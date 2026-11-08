# Aegis 访问控制插件 (@aegis/dsh-plugin-access-control)

通用命令执行与参数二级白名单安全访问控制插件（DeepSeek Harness 独立插件）。

> **当前运行状态说明**：本插件目前**默认处于停用状态 (`enabled: false`)**。在靶场演练与漏洞攻坚场景下，智能体需要自由调用各类工具与 payload；若需要开启二级白名单拦截与防自篡改防护，可通过前端界面右下角按钮或配置文件将 `enabled` 设为 `true`。

---

## 一、插件架构图

```mermaid
flowchart TD
    AgentCall["智能体工具调用\n(bash / web_fetch / read / write / edit)"] --> GuardHook["DSH 全局拦截器\n(ctx.tools.guard)"]
    
    GuardHook --> CheckSwitch{"策略总开关\n(policy.enabled ?)"}
    CheckSwitch -- "false (停用)" --> AllowPassthrough["放行：直接透传执行\n(POLICY_DISABLED)"]
    
    CheckSwitch -- "true (启用)" --> Layer1{"第一关：Shell 拼接检查\n(; | & $() > >> `)"}
    Layer1 -- "命中拼接符" --> Deny1["拦截：SHELL_CHAINING_BLOCKED"]
    
    Layer1 -- "通过" --> Layer2{"第二关：工具/命令级检查\n(bin 是否在 allowedCommands ?)"}
    Layer2 -- "未在白名单" --> Deny2["拦截：COMMAND_NOT_IN_WHITELIST"]
    
    Layer2 -- "通过" --> Layer3{"第三关：防自篡改与高危路径\n(forbiddenPaths / protectedConfig)"}
    Layer3 -- "命中敏感路径" --> Deny3["拦截：CONFIG_TAMPER_BLOCKED"]
    
    Layer3 -- "通过" --> Layer4{"第四关：按工具参数白名单\n(argWhitelistEnabled ?)"}
    Layer4 -- "false (未开启)" --> AllowArg["放行：WHITELIST_PASS\n(不限制参数对象)"]
    Layer4 -- "true (开启)" --> MatchArg{"校验目标对象\n(是否命中 allowedArgs 规则 ?)"}
    MatchArg -- "未命中" --> Deny4["拦截：ARG_NOT_IN_WHITELIST"]
    MatchArg -- "命中" --> AllowArg
    
    Deny1 --> AuditLog["审计日志与状态黑板同步\n(runtime.accessAuditLog / R# 门禁拦截)"]
    Deny2 --> AuditLog
    Deny3 --> AuditLog
    Deny4 --> AuditLog
    AllowArg --> NativeExec["调用原生底层工具/执行命令"]

    subgraph UI ["独立控制台接口"]
        WebReq["HTTP GET/POST /aegis-acl-api"] --> AclApiHandler["ACL 前缀路由处理"]
        AclApiHandler <--> AuditLog
        AclApiHandler <--> PolicyState["内存运行时策略 (runtime.accessPolicy)"]
    end
```

---

## 二、核心防护机制

1. **底层防注入**：拦截常见管道、后台执行、变量替换与重定向操作；
2. **命令级与参数级解耦**：每个工具支持独立配置 `argWhitelistEnabled` 与 `allowedArgs`；
3. **防自篡改保护**：阻止智能体读写 `cordis.patch.yml`、`aegis-access-control` 等配置文件；
4. **测试环境一键停用**：在本地物理隔离靶场测试流程中可将 `enabled` 设为 `false`，彻底避免误拦截正常探测参数。

---

## 三、文件与 Prompt 结构

- `index.mjs`：插件入口、策略校验引擎与拦截挂载
- `client.js`：独立 Web 控制台前端组件
- `prompts/access-policy.md`：访问控制与执行安全底线策略规范文档

