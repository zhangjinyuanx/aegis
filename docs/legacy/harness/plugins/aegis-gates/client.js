/**
 * @aegis/dsh-plugin-gates (Native Primitives Client UI)
 *
 * Aegis 协同任务板与双门禁控制面板 (@aegis/dsh-plugin-gates)
 * 纯粹呈现：S1~S6 阶段流线、子任务分配、准入/准出双门禁与三态协同监控
 */
window.__ModuleLoader__.load({
  id: "@aegis/dsh-plugin-gates",
  factory(require) {
    const module = { exports: {} };
    const exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const React = require("react");
    const { useState, useEffect, useCallback } = React;
    const { Button, Tooltip, Modal, Tag, StateDot, Toast } = require("@deepseek-ai/dsh-client-ui-primitives");
    const h = React.createElement;

    // 宽幅 Modal 样式：三个 Aegis 插件共用同一 style id 与类名，
    // 谁先加载谁注入，后续插件命中 getElementById 直接复用，全站仅一份。
    const WIDE_MODAL_STYLE_ID = "aegis-wide-modal-style";
    const WIDE_MODAL_CLASS = "aegis-modal-wide";
    function ensureWideModalStyles() {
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

    async function apiGet(path) {
      const r = await fetch(`/aegis-api${path}`, { cache: "no-store" });
      return r.json();
    }

    async function apiPost(action, payload = {}) {
      const r = await fetch("/aegis-api/action", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, ...payload }),
      });
      return r.json();
    }

    function TaskBoardContent({ onClose }) {
      const [data, setData] = useState(null);
      const [toast, setToast] = useState("");

      const refresh = useCallback(async () => {
        try {
          const res = await apiGet("/state");
          if (res && res.ok) {
            setData(res);
          }
        } catch {}
      }, []);

      useEffect(() => {
        refresh();
        const timer = setInterval(refresh, 1500);
        return () => clearInterval(timer);
      }, [refresh]);

      const state = data?.state || {};
      const steps = state.steps || [];
      const tasks = state.tasks || [];
      const metrics = state.metrics || { modelCalls: 0, costUsd: 0 };
      const targetUrl = state.scope?.targetUrl || "未设定目标";

      const notify = (msg) => {
        setToast(String(msg || "操作已完成"));
      };

      // Toast 自身负责淡出计时，这里只在其 onDone 时清空状态，
      // 避免遗留 setTimeout 在组件卸载后触发 setState。
      const handleSteer = async (taskId) => {
        try {
          const res = await apiPost("steer_task", { taskId, note: "网页端人工介入解除卡死并恢复" });
          notify(res?.ok === false ? res.message || "改派失败" : res?.message || "已提交人工介入");
          refresh();
        } catch (err) {
          notify(`改派请求失败：${err.message}`);
        }
      };

      const handleOpenEvidence = (evidenceId) => {
        window.dispatchEvent(new CustomEvent("aegis-evidence:open", { detail: { id: evidenceId } }));
      };

      const verifiedCount = tasks.filter((t) => t.status === "VERIFIED").length;

      return h(
        "div",
        {
          style: {
            display: "flex",
            flexDirection: "column",
            gap: "14px",
            color: "var(--dsw-alias-label-primary, #0f172a)",
            fontSize: "13px",
            maxHeight: "78vh",
            overflowY: "auto",
            padding: "2px",
          },
        },

        // Top Status Summary Strip
        h(
          "div",
          {
            style: {
              background: "var(--dsw-alias-bg-layer-2, #f8fafc)",
              border: "1px solid var(--dsw-alias-border-l2, #e2e8f0)",
              borderRadius: "var(--dsw-radius-sm, 8px)",
              padding: "10px 14px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "8px",
            },
          },
          h(
            "div",
            { style: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" } },
            h(StateDot, { state: state.status === "RUNNING" ? "ongoing" : state.status === "COMPLETED" ? "done" : "idle" }),
            h(
              Tag,
              { tone: state.status === "RUNNING" ? "info" : state.status === "COMPLETED" ? "success" : "neutral" },
              state.status === "RUNNING" ? "评估中 (RUNNING)" : state.status === "COMPLETED" ? "已完成 (COMPLETED)" : "就绪 (IDLE)"
            ),
            h(Tag, { tone: "outline" }, `实例: ${state.runId || "-"}`),
            h(Tag, { tone: "outline" }, `API: ${metrics.modelCalls || 0}次 ($${(metrics.costUsd || 0).toFixed(4)})`),
            h(Tag, { tone: "warning" }, `靶场: ${targetUrl}`)
          ),
          h(
            "div",
            { style: { display: "flex", alignItems: "center", gap: "8px" } },
            h(
              "select",
              {
                style: {
                  background: "var(--dsw-alias-bg-layer-1, #ffffff)",
                  border: "1px solid var(--dsw-alias-border-l2, #e2e8f0)",
                  borderRadius: "var(--dsw-radius-sm, 8px)",
                  padding: "4px 8px",
                  fontSize: "12px",
                  color: "var(--dsw-alias-label-primary, #0f172a)",
                },
                value: state.runId || "",
                onChange: async (e) => {
                  await apiPost("switch_run", { runId: e.target.value });
                  refresh();
                },
              },
              (data?.recentRuns || []).map((r) => h("option", { key: r, value: r }, `历史: ${r}`))
            ),
            h(
              Button,
              {
                variant: "outline",
                size: "sm",
                onClick: async () => {
                  const res = await apiPost("new_run");
                  notify(res.message);
                  refresh();
                },
              },
              "+ 新建实例"
            )
          )
        ),

        toast
          ? h(Toast, { key: toast, text: toast, tone: "success", holdMs: 3600, onDone: () => setToast("") })
          : null,

        // 6-Stage Pipeline Stepper
        h(
          "div",
          null,
          h(
            "div",
            { style: { fontSize: "12px", fontWeight: 600, color: "var(--dsw-alias-label-secondary, #64748b)", marginBottom: "6px" } },
            "安全评测流线 (6-Stage Pipeline)"
          ),
          h(
            "div",
            {
              style: {
                display: "grid",
                gridTemplateColumns: "repeat(6, 1fr)",
                gap: "8px",
              },
            },
            steps.map((st) => {
              const isDone = st.status === "DONE";
              const isRun = st.status === "RUNNING";
              return h(
                "div",
                {
                  key: st.id,
                  style: {
                    padding: "8px 10px",
                    borderRadius: "var(--dsw-radius-sm, 8px)",
                    border: `1px solid ${
                      isRun
                        ? "var(--dsw-alias-state-business-primary, #3b82f6)"
                        : isDone
                          ? "color-mix(in srgb, var(--dsw-alias-state-success-primary) 30%, transparent)"
                          : "var(--dsw-alias-border-l2, #e2e8f0)"
                    }`,
                    background: isRun
                      ? "var(--dsw-alias-state-business-tertiary, #e4edfd)"
                      : isDone
                        ? "var(--dsw-alias-state-success-tertiary, #e6faed)"
                        : "var(--dsw-alias-bg-layer-2, #f8fafc)",
                    display: "flex",
                    flexDirection: "column",
                    gap: "2px",
                  },
                },
                h(
                  "div",
                  { style: { display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "12px", fontWeight: 600 } },
                  h("span", { style: { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, st.title || st.id),
                  h(StateDot, {
                    state: isDone ? "done" : isRun ? "ongoing" : "idle",
                    appearance: "step",
                    size: 14,
                  })
                ),
                h(
                  "div",
                  {
                    style: {
                      fontSize: "11px",
                      color: "var(--dsw-alias-label-tertiary, #64748b)",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    },
                  },
                  (st.items && st.items.length > 0 ? st.items[st.items.length - 1].text : null) || "等待前序就绪..."
                )
              );
            })
          )
        ),

        // Task Board Title & Gate Hint
        h(
          "div",
          { style: { display: "flex", justifyContent: "space-between", alignItems: "center" } },
          h(
            "div",
            { style: { fontSize: "13px", fontWeight: 600 } },
            `子任务与双门禁控制 (${verifiedCount} 已核验 / ${tasks.length} 总任务)`
          ),
          h(
            "div",
            { style: { fontSize: "12px", color: "var(--dsw-alias-label-tertiary, #64748b)" } },
            "门禁机制：【准入授权门禁】与【准出取证核验门禁】独立把关"
          )
        ),

        // Task Cards Stream
        tasks.length === 0
          ? h(
              "div",
              {
                style: {
                  padding: "36px 20px",
                  textAlign: "center",
                  color: "var(--dsw-alias-label-tertiary, #64748b)",
                  border: "1px dashed var(--dsw-alias-border-l2, #cbd5e1)",
                  borderRadius: "var(--dsw-radius-md, 12px)",
                  background: "var(--dsw-alias-bg-layer-2, #f8fafc)",
                },
              },
              h("div", { style: { fontSize: "20px", marginBottom: "6px" } }, "⏳"),
              h("div", { style: { fontWeight: 600, color: "var(--dsw-alias-label-primary, #334155)" } }, "暂无拆解任务"),
              h(
                "div",
                { style: { fontSize: "12px", marginTop: "4px" } },
                "在主聊天框输入自然语言目标，AI 将自主拆解并推进双门禁取证任务流"
              )
            )
          : tasks.map((t) => {
              const isVerified = t.status === "VERIFIED";
              const isRunning = t.status === "TOOL_RUNNING";
              const isStalled = t.status === "POSSIBLE_STALL" || t.status === "REJECTED";

              return h(
                "div",
                {
                  key: t.id,
                  style: {
                    background: "var(--dsw-alias-bg-layer-1, #ffffff)",
                    border: "1px solid var(--dsw-alias-border-l2, #e2e8f0)",
                    borderRadius: "var(--dsw-radius-md, 12px)",
                    padding: "12px 14px",
                    boxShadow: "0 1px 2px rgba(0, 0, 0, 0.02)",
                  },
                },
                // Card Top Row
                h(
                  "div",
                  { style: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "6px" } },
                  h(
                    "div",
                    { style: { display: "flex", alignItems: "center", gap: "8px" } },
                    h(Tag, { tone: "info" }, t.id),
                    h("span", { style: { fontSize: "13px", fontWeight: 600 } }, t.title)
                  ),
                  h(
                    "div",
                    { style: { display: "flex", alignItems: "center", gap: "6px" } },
                    h(StateDot, { state: isVerified ? "done" : isRunning ? "ongoing" : isStalled ? "error" : "idle" }),
                    h(
                      Tag,
                      { tone: isVerified ? "success" : isRunning ? "info" : isStalled ? "danger" : "neutral" },
                      isVerified ? "已核验 (Verified)" : isRunning ? "执行中" : isStalled ? "需介入" : "待执行"
                    )
                  )
                ),

                // Card Meta Row
                h(
                  "div",
                  {
                    style: {
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      fontSize: "12px",
                      color: "var(--dsw-alias-label-tertiary, #64748b)",
                      marginBottom: "8px",
                      flexWrap: "wrap",
                    },
                  },
                  h(Tag, { tone: "neutral" }, `👤 ${t.role || "SecResearcher"}`),
                  t.activeTool ? h(Tag, { tone: "outline" }, `🔧 工具: ${t.activeTool}`) : null,
                  h("span", null, `🔗 依赖: ${(t.dependsOn || []).length ? t.dependsOn.join(", ") : "无依赖"}`),

                  // Dual Gates Tags
                  h(
                    "div",
                    { style: { marginLeft: "auto", display: "flex", gap: "6px" } },
                    h(
                      Tag,
                      { tone: t.admission === "PASSED" ? "success" : t.admission === "REJECTED" ? "danger" : "neutral" },
                      `准入: ${t.admission === "PASSED" ? "✓ PASSED" : t.admission === "REJECTED" ? "✗ REJECTED" : "○ 待审"}`
                    ),
                    h(
                      Tag,
                      {
                        tone: t.acceptance === "PASSED" ? "success" : t.acceptance === "REJECTED" ? "danger" : "neutral",
                        style: { cursor: t.outputEvidenceIds?.length ? "pointer" : "default" },
                        onClick: () => {
                          if (t.outputEvidenceIds?.length) {
                            handleOpenEvidence(t.outputEvidenceIds[0]);
                          }
                        },
                        title: t.outputEvidenceIds?.length ? "点击在证据黑板中检视此证据" : "",
                      },
                      `准出: ${
                        t.acceptance === "PASSED"
                          ? `✓ PASSED (${(t.outputEvidenceIds || []).join(", ")})`
                          : t.acceptance === "REJECTED"
                          ? "✗ 打回重测"
                          : "○ 待验"
                      }`
                    )
                  )
                ),

                // Progress Message Box
                h(
                  "div",
                  {
                    style: {
                      padding: "8px 12px",
                      borderRadius: "var(--dsw-radius-sm, 8px)",
                      background: "var(--dsw-alias-bg-layer-2, #f8fafc)",
                      border: "1px solid var(--dsw-alias-border-l2, #f1f5f9)",
                      fontSize: "12px",
                      color: "var(--dsw-alias-label-secondary, #334155)",
                      lineHeight: 1.45,
                      marginBottom: "8px",
                    },
                  },
                  t.progress || "任务已就绪，等待调度取证..."
                ),

                // Bottom Actions Row
                h(
                  "div",
                  { style: { display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" } },
                  h(
                    "div",
                    { style: { display: "flex", alignItems: "center", gap: "6px" } },
                    (t.outputEvidenceIds || []).length > 0
                      ? h(
                          React.Fragment,
                          null,
                          h("span", { style: { fontSize: "12px", color: "var(--dsw-alias-label-tertiary, #64748b)" } }, "产出证据原件:"),
                          (t.outputEvidenceIds || []).map((eid) =>
                            h(
                              Button,
                              {
                                key: eid,
                                variant: "outline",
                                size: "sm",
                                onClick: () => handleOpenEvidence(eid),
                                title: "点击在证据黑板中查看",
                              },
                              `📄 ${eid}`
                            )
                          )
                        )
                      : null
                  ),
                  isStalled
                    ? h(
                        Button,
                        { variant: "primary", size: "sm", onClick: () => handleSteer(t.id) },
                        "↺ 人工恢复 / 改派"
                      )
                    : null
                )
              );
            })
      );
    }

    function TaskBoardTrigger() {
      const [open, setOpen] = useState(false);
      useEffect(() => {
        ensureWideModalStyles();
        const handler = () => setOpen(true);
        window.addEventListener("aegis-taskboard:open", handler);
        return () => window.removeEventListener("aegis-taskboard:open", handler);
      }, []);

      return h(
        React.Fragment,
        null,
        h(
          Tooltip,
          { label: "打开协同任务板 (S1~S6评测流线与双门禁状态)", side: "bottom", delayMs: 400 },
          h(
            Button,
            {
              variant: "outline",
              size: "sm",
              onClick: () => setOpen(true),
            },
            h("span", { style: { marginRight: "4px" } }, "📊"),
            "协同任务板"
          )
        ),
        open
          ? h(
              Modal,
              {
                open: true,
                className: WIDE_MODAL_CLASS,
                title: "📊 Aegis 协同任务板",
                description: "6 阶段安全评测流线与准入/准出双重门禁防线 (Task Board)",
                closeLabel: "关闭",
                onClose: () => setOpen(false),
                footer: h(
                  "div",
                  { style: { display: "flex", justifyContent: "flex-end", width: "100%" } },
                  h(Button, { variant: "primary", size: "sm", onClick: () => setOpen(false) }, "完成")
                ),
              },
              h(TaskBoardContent, { onClose: () => setOpen(false) })
            )
          : null
      );
    }

    const inject = ["slots"];

    function apply(ctx) {
      ensureWideModalStyles();

      ctx.slots.inject("conversation.session.header.actions", () =>
        ctx.slots.register(
          {
            name: "conversation.session.header.actions",
            id: "aegis-gates-header-btn",
            order: 6,
          },
          TaskBoardTrigger
        )
      );
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  },
});

