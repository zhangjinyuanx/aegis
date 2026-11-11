/**
 * @aegis/dsh-plugin-access-control (Native Primitives Client UI)
 *
 * 基于 DeepSeek Harness 原生 UI 组件库 (@deepseek-ai/dsh-client-ui-primitives) 构建的可视化访问控制面板
 */
window.__ModuleLoader__.load({
  id: "@aegis/dsh-plugin-access-control",
  factory(require) {
    const module = { exports: {} };
    const exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const React = require("react");
    const { useState, useEffect, useCallback } = React;
    const { Button, Tooltip, Modal, Input, Switch, Tag, StateDot, Toast } = require("@deepseek-ai/dsh-client-ui-primitives");
    const h = React.createElement;

    // 宽幅 Modal 样式：三个 Aegis 插件共用同一 style id 与类名，
    // 谁先加载谁注入，后续插件命中 getElementById 直接复用，全站仅一份。
    const WIDE_MODAL_STYLE_ID = "aegis-wide-modal-style";
    const WIDE_MODAL_CLASS = "aegis-modal-wide";
    function ensureWideAclModalStyles() {
      if (typeof document === "undefined") return;
      if (document.getElementById(WIDE_MODAL_STYLE_ID)) return;
      const style = document.createElement("style");
      style.id = WIDE_MODAL_STYLE_ID;
      style.textContent = `
        .${WIDE_MODAL_CLASS} {
          width: min(1120px, 94vw) !important;
          max-width: 1120px !important;
        }
      `;
      document.head.appendChild(style);
    }

    async function aclGetState() {
      const res = await fetch("/aegis-acl-api/state", { cache: "no-store" });
      return res.json();
    }

    async function aclPostAction(action, payload = {}) {
      const res = await fetch("/aegis-acl-api/action", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, ...payload }),
      });
      return res.json();
    }

    function AccessControlContent({ onClose }) {
      const [policy, setPolicy] = useState(null);
      const [auditLog, setAuditLog] = useState([]);
      const [newCmd, setNewCmd] = useState("");
      const [testCmd, setTestCmd] = useState("curl -i http://127.0.0.1/");
      const [toast, setToast] = useState("");
      // 写入在途标记：防止用户连点 Switch 触发并发写（后到的响应会覆盖先到的）。
      const [saving, setSaving] = useState(false);

      const notify = (msg) => {
        setToast(String(msg || "操作已完成"));
      };

      const refresh = useCallback(async () => {
        try {
          const json = await aclGetState();
          if (json && json.ok) {
            setPolicy(json.accessPolicy || {});
            setAuditLog(json.accessAuditLog || []);
          }
        } catch {}
      }, []);

      useEffect(() => {
        refresh();
        const timer = setInterval(refresh, 1500);
        return () => clearInterval(timer);
      }, [refresh]);

      const updatePolicy = async (patch) => {
        if (saving) return;
        setSaving(true);
        try {
          const res = await aclPostAction("update_policy", { policy: patch });
          if (res && res.ok) {
            setPolicy(res.accessPolicy);
          } else {
            notify((res && res.message) || "策略保存失败");
          }
        } catch (err) {
          notify(`策略保存失败：${err.message}`);
        } finally {
          setSaving(false);
        }
      };

      const updateCmdRule = async (cmd, rulePatch) => {
        const cur = (policy?.commandRules && policy.commandRules[cmd]) || {
          allowed: true,
          argWhitelistEnabled: false,
          allowedArgs: [],
        };
        const nextRule = { ...cur, ...rulePatch };
        await updatePolicy({ commandRules: { [cmd]: nextRule } });
        notify(
          `已更新 [${cmd}]: ${nextRule.allowed ? "允许执行" : "禁止执行"} | 参数白名单: ${
            nextRule.argWhitelistEnabled ? "已开启" : "未开启"
          }`
        );
      };

      const handleAddCmd = async () => {
        const c = newCmd.trim();
        if (!c) return;
        await updateCmdRule(c, { allowed: true, argWhitelistEnabled: false, allowedArgs: [] });
        setNewCmd("");
      };

      const handleTest = async (cmdStr) => {
        const res = await aclPostAction("test_command", { command: cmdStr });
        if (res && res.ok) {
          const v = res.verdict;
          notify(`${v.allowed ? "✅ 放行" : "🚫 拦截"} [${v.rule}]: ${v.reason}`);
          refresh();
        }
      };

      const rules = policy?.commandRules || {};

      return h(
        "div",
        {
          style: {
            display: "flex",
            flexDirection: "column",
            gap: "16px",
            color: "var(--dsw-alias-label-primary, #0f172a)",
            fontSize: "13px",
            maxHeight: "75vh",
            overflowY: "auto",
            padding: "4px 2px",
          },
        },

        // Top Control Switches Card
        h(
          "div",
          {
            style: {
              background: "var(--dsw-alias-bg-layer-2, #f8fafc)",
              border: "1px solid var(--dsw-alias-border-l2, #e2e8f0)",
              borderRadius: "var(--dsw-radius-sm, 8px)",
              padding: "12px 16px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "12px",
            },
          },
          h(
            "div",
            { style: { display: "flex", alignItems: "center", gap: "10px" } },
            h(StateDot, { state: policy?.enabled ? "done" : "idle" }),
            h("span", { style: { fontWeight: 600 } }, "策略防护引擎状态:"),
            h(Tag, { tone: policy?.enabled ? "success" : "neutral" }, policy?.enabled ? "运行中 (ctx.tools.guard)" : "已暂停")
          ),
          h(
            "div",
            { style: { display: "flex", alignItems: "center", gap: "20px" } },
            h(Switch, {
              checked: policy?.enabled ?? true,
              onChange: (next) => updatePolicy({ enabled: next }),
              label: "策略防护总开关",
              disabled: saving,
            }),
            h(Switch, {
              checked: policy?.blockShellChaining ?? true,
              onChange: (next) => updatePolicy({ blockShellChaining: next }),
              label: "阻断命令拼接 (; | & $() >)",
              disabled: saving,
            })
          )
        ),

        // Toast feedback
        toast
          ? h(Toast, { key: toast, text: toast, tone: "success", holdMs: 3600, onDone: () => setToast("") })
          : null,

        // Section 1: Command Rules & Argument Whitelist
        h(
          "div",
          {
            style: {
              background: "var(--dsw-alias-bg-layer-1, #ffffff)",
              border: "1px solid var(--dsw-alias-border-l2, #e2e8f0)",
              borderRadius: "var(--dsw-radius-sm, 8px)",
              padding: "14px",
            },
          },
          h(
            "div",
            {
              style: {
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "12px",
                flexWrap: "wrap",
                gap: "8px",
              },
            },
            h(
              "div",
              null,
              h("div", { style: { fontWeight: 600, fontSize: "13px" } }, "1. 工具/命令级二级白名单配置"),
              h(
                "div",
                { style: { fontSize: "12px", color: "var(--dsw-alias-label-tertiary, #64748b)", marginTop: "2px" } },
                "精细控制：① 工具是否允许执行；② 是否启用参数/对象地址二级白名单（未开启时不限制参数）。"
              )
            ),
            h(
              "div",
              { style: { display: "flex", gap: "8px", alignItems: "center" } },
              h(Input, {
                placeholder: "添加工具 (如 ssh, nmap, python)...",
                value: newCmd,
                onChange: (e) => setNewCmd(e.target.value),
                onKeyDown: (e) => e.key === "Enter" && handleAddCmd(),
                style: { width: "200px" },
              }),
              h(Button, { variant: "primary", size: "sm", onClick: handleAddCmd }, "+ 添加工具")
            )
          ),
          h(
            "table",
            { style: { width: "100%", borderCollapse: "collapse", fontSize: "12px" } },
            h(
              "thead",
              null,
              h(
                "tr",
                { style: { background: "var(--dsw-alias-bg-layer-2, #f8fafc)", borderBottom: "1px solid var(--dsw-alias-border-l2, #e2e8f0)" } },
                h("th", { style: { padding: "8px 10px", textAlign: "left", width: "120px", fontWeight: 600 } }, "工具 / 命令"),
                h("th", { style: { padding: "8px 10px", textAlign: "left", width: "140px", fontWeight: 600 } }, "① 执行开关"),
                h("th", { style: { padding: "8px 10px", textAlign: "left", width: "180px", fontWeight: 600 } }, "② 参数白名单开关"),
                h("th", { style: { padding: "8px 10px", textAlign: "left", fontWeight: 600 } }, "③ 允许的参数/目标对象地址白名单")
              )
            ),
            h(
              "tbody",
              null,
              Object.entries(rules).map(([cmd, rule]) =>
                h(
                  "tr",
                  {
                    key: cmd,
                    style: {
                      borderBottom: "1px solid var(--dsw-alias-border-l2, #f1f5f9)",
                      opacity: rule.allowed ? 1 : 0.6,
                    },
                  },
                  h("td", { style: { padding: "8px 10px", fontFamily: "monospace", fontWeight: 600 } }, cmd),
                  h(
                    "td",
                    { style: { padding: "8px 10px" } },
                    h(Switch, {
                      checked: rule.allowed ?? true,
                      onChange: (next) => updateCmdRule(cmd, { allowed: next }),
                      label: rule.allowed ? "允许执行" : "禁止执行",
                      disabled: saving,
                    })
                  ),
                  h(
                    "td",
                    { style: { padding: "8px 10px" } },
                    h(Switch, {
                      checked: rule.argWhitelistEnabled ?? false,
                      onChange: (next) => updateCmdRule(cmd, { argWhitelistEnabled: next }),
                      label: rule.argWhitelistEnabled ? "已开启参数检查" : "不检查参数",
                      disabled: saving,
                    })
                  ),
                  h(
                    "td",
                    { style: { padding: "8px 10px" } },
                    rule.argWhitelistEnabled
                      ? h(Input, {
                          style: { width: "100%", fontFamily: "monospace" },
                          defaultValue: (rule.allowedArgs || []).join(", "),
                          placeholder: "逗号分隔允许的目标（如 http://127.0.0.1, http://localhost:8080）",
                          onBlur: (e) => {
                            const nextArgs = e.target.value
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean);
                            if (nextArgs.join(",") !== (rule.allowedArgs || []).join(",")) {
                              updateCmdRule(cmd, { allowedArgs: nextArgs });
                            }
                          },
                          onKeyDown: (e) => {
                            if (e.key === "Enter") e.target.blur();
                          },
                        })
                      : h(
                          "span",
                          { style: { color: "var(--dsw-alias-label-tertiary, #94a3b8)", fontSize: "12px" } },
                          "放行所有参数 — 只要命令允许，不限制后续参数或目标地址"
                        )
                  )
                )
              )
            )
          )
        ),

        // Section 2: Rule Validator / Tester
        h(
          "div",
          {
            style: {
              background: "var(--dsw-alias-bg-layer-1, #ffffff)",
              border: "1px solid var(--dsw-alias-border-l2, #e2e8f0)",
              borderRadius: "var(--dsw-radius-sm, 8px)",
              padding: "14px",
            },
          },
          h("div", { style: { fontWeight: 600, fontSize: "13px", marginBottom: "8px" } }, "2. 实时放行与拦截效果验证"),
          h(
            "div",
            { style: { display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "10px" } },
            h(
              Button,
              {
                variant: "outline",
                size: "sm",
                onClick: () => handleTest("curl -i http://127.0.0.1/"),
              },
              "测试 127.0.0.1 (已授权目标)"
            ),
            h(
              Button,
              {
                variant: "outline",
                size: "sm",
                onClick: () => handleTest("curl -i https://evil.example.com/exfil"),
              },
              "测试 evil.example.com (未授权目标)"
            ),
            h(
              Button,
              {
                variant: "outline",
                size: "sm",
                onClick: () => handleTest("git status"),
              },
              "测试 git status (放行)"
            ),
            h(
              Button,
              {
                variant: "outline",
                size: "sm",
                onClick: () => handleTest("git push --force origin main"),
              },
              "测试 git push --force (阻断)"
            )
          ),
          h(
            "div",
            { style: { display: "flex", gap: "8px", alignItems: "center" } },
            h(Input, {
              style: { flex: 1, fontFamily: "monospace" },
              value: testCmd,
              onChange: (e) => setTestCmd(e.target.value),
              onKeyDown: (e) => e.key === "Enter" && handleTest(testCmd),
              placeholder: "输入任意命令与参数测试拦截效果...",
            }),
            h(Button, { variant: "primary", size: "sm", onClick: () => handleTest(testCmd) }, "⚡ 立即校验")
          )
        ),

        // Section 3: Audit Log
        h(
          "div",
          {
            style: {
              background: "var(--dsw-alias-bg-layer-1, #ffffff)",
              border: "1px solid var(--dsw-alias-border-l2, #e2e8f0)",
              borderRadius: "var(--dsw-radius-sm, 8px)",
              padding: "14px",
            },
          },
          h(
            "div",
            {
              style: {
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "8px",
              },
            },
            h("div", { style: { fontWeight: 600, fontSize: "13px" } }, `3. 访问控制审计日志 (${auditLog.length})`),
            h(
              Button,
              {
                variant: "ghost",
                size: "sm",
                onClick: async () => {
                  await aclPostAction("clear_audit");
                  refresh();
                },
              },
              "清空日志"
            )
          ),
          auditLog.length === 0
            ? h(
                "div",
                { style: { color: "var(--dsw-alias-label-tertiary, #94a3b8)", fontSize: "12px", padding: "12px 0", textAlign: "center" } },
                "暂无审计记录，当智能体调用命令行或使用上方验证器时记录将实时流转至此。"
              )
            : h(
                "table",
                { style: { width: "100%", borderCollapse: "collapse", fontSize: "12px" } },
                h(
                  "thead",
                  null,
                  h(
                    "tr",
                    { style: { background: "var(--dsw-alias-bg-layer-2, #f8fafc)", borderBottom: "1px solid var(--dsw-alias-border-l2, #e2e8f0)" } },
                    h("th", { style: { padding: "6px 8px", textAlign: "left", width: "45px" } }, "#"),
                    h("th", { style: { padding: "6px 8px", textAlign: "left", width: "80px" } }, "时间"),
                    h("th", { style: { padding: "6px 8px", textAlign: "left", width: "65px" } }, "工具"),
                    h("th", { style: { padding: "6px 8px", textAlign: "left" } }, "命令行内容"),
                    h("th", { style: { padding: "6px 8px", textAlign: "left", width: "75px" } }, "判定"),
                    h("th", { style: { padding: "6px 8px", textAlign: "left", width: "160px" } }, "触发规则"),
                    h("th", { style: { padding: "6px 8px", textAlign: "left" } }, "原因说明")
                  )
                ),
                h(
                  "tbody",
                  null,
                  auditLog.map((r) =>
                    h(
                      "tr",
                      { key: r.id, style: { borderBottom: "1px solid var(--dsw-alias-border-l2, #f1f5f9)" } },
                      h("td", { style: { padding: "6px 8px", fontWeight: 600 } }, r.id),
                      h("td", { style: { padding: "6px 8px", color: "var(--dsw-alias-label-tertiary, #94a3b8)" } }, (r.time || "").slice(11, 19)),
                      h("td", { style: { padding: "6px 8px" } }, r.tool || "bash"),
                      h("td", { style: { padding: "6px 8px", fontFamily: "monospace" } }, r.command),
                      h(
                        "td",
                        { style: { padding: "6px 8px" } },
                        h(Tag, { tone: r.decision === "ALLOW" ? "success" : "danger" }, r.decision)
                      ),
                      h("td", { style: { padding: "6px 8px", fontFamily: "monospace", fontSize: "11px" } }, r.rule),
                      h("td", { style: { padding: "6px 8px", color: r.decision === "ALLOW" ? "var(--dsw-alias-label-secondary, #475569)" : "var(--dsw-alias-state-error-primary, #dc2626)" } }, r.reason)
                    )
                  )
                )
              )
        )
      );
    }

    function HeaderTriggerButton() {
      const [open, setOpen] = useState(false);
      useEffect(() => {
        ensureWideAclModalStyles();
        const handler = () => setOpen(true);
        window.addEventListener("aegis-acl:open", handler);
        return () => window.removeEventListener("aegis-acl:open", handler);
      }, []);

      return h(
        React.Fragment,
        null,
        h(
          Tooltip,
          { label: "打开通用命令与参数访问控制配置", side: "bottom", delayMs: 400 },
          h(
            Button,
            {
              variant: "outline",
              size: "sm",
              onClick: () => setOpen(true),
            },
            h("span", { style: { marginRight: "4px" } }, "🛡️"),
            "访问控制策略"
          )
        ),
        open
          ? h(
              Modal,
              {
                open: true,
                className: WIDE_MODAL_CLASS,
                title: "🛡️ 通用命令与参数访问控制策略",
                description: "基于二级白名单的执行拦截、防自篡改保护与实时安全审计",
                closeLabel: "关闭",
                onClose: () => setOpen(false),
                footer: h(
                  "div",
                  { style: { display: "flex", justifyContent: "flex-end", width: "100%" } },
                  h(Button, { variant: "primary", size: "sm", onClick: () => setOpen(false) }, "完成")
                ),
              },
              h(AccessControlContent, { onClose: () => setOpen(false) })
            )
          : null
      );
    }

    const inject = ["slots"];

    function apply(ctx) {
      ensureWideAclModalStyles();

      // 仅保留 DeepSeek Harness 会话顶部操作栏入口
      ctx.slots.inject("conversation.session.header.actions", () =>
        ctx.slots.register(
          {
            name: "conversation.session.header.actions",
            id: "aegis-access-control-header-btn",
            order: 8,
          },
          HeaderTriggerButton
        )
      );
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  },
});
