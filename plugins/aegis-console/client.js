/**
 * @aegis/dsh-plugin-console (Native Primitives Client UI)
 *
 * 基于 DeepSeek Harness 原生 UI 组件库 (@deepseek-ai/dsh-client-ui-primitives) 构建的 Aegis 安全控制台
 */
window.__ModuleLoader__.load({
  id: "@aegis/dsh-plugin-console",
  factory(require) {
    const module = { exports: {} };
    const exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const React = require("react");
    const { useState, useEffect, useCallback } = React;
    const { Button, Tooltip, Modal, Tag, StateDot, Input } = require("@deepseek-ai/dsh-client-ui-primitives");
    const h = React.createElement;

    const STYLE_ID = "aegis-console-modal-wide-style";
    function ensureWideModalStyles() {
      if (typeof document === "undefined") return;
      if (!document.getElementById(STYLE_ID)) {
        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = `
          .aegis-modal-wide {
            width: min(1120px, 94vw) !important;
            max-width: 1120px !important;
          }
        `;
        document.head.appendChild(style);
      }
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

    function AegisConsoleContent({ onClose }) {
      const [tab, setTab] = useState("board");
      const [data, setData] = useState(null);
      const [toast, setToast] = useState("");
      const [selectedEvId, setSelectedEvId] = useState("E1");
      const [evDetail, setEvDetail] = useState(null);
      const [bbFilter, setBbFilter] = useState("ALL");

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
        const timer = setInterval(refresh, 1200);
        return () => clearInterval(timer);
      }, [refresh]);

      const loadEvidence = useCallback(async (id) => {
        setSelectedEvId(id);
        try {
          const res = await apiGet(`/evidence?id=${encodeURIComponent(id)}`);
          if (res && res.ok) setEvDetail(res);
          else setEvDetail({ id, content: res.message || "未找到该证据原件" });
        } catch (e) {
          setEvDetail({ id, content: e.message });
        }
      }, []);

      useEffect(() => {
        if (tab === "blackboard" && selectedEvId) {
          loadEvidence(selectedEvId);
        }
      }, [tab, selectedEvId, loadEvidence]);

      const state = data?.state || {};
      const steps = state.steps || [];
      const tasks = state.tasks || [];
      const bb = state.blackboard || { evidence: [], observations: [], hypotheses: [], findings: [], reviews: [] };
      const metrics = state.metrics || { modelCalls: 0, costUsd: 0 };
      const targetUrl = state.scope?.targetUrl || "http://192.168.98.129";

      const notify = (msg) => {
        setToast(msg);
        setTimeout(() => setToast(""), 4500);
      };

      const handleSteer = async (taskId) => {
        const res = await apiPost("steer_task", { taskId, note: "网页端人工介入解除卡死并恢复" });
        notify(res.message);
        refresh();
      };

      const allBbRows = [
        ...(bb.evidence || []).map((r) => ({ ...r, category: "E", label: "证据原件" })),
        ...(bb.observations || []).map((r) => ({ ...r, category: "O", label: "观测记录", summary: r.text || r.summary })),
        ...(bb.hypotheses || []).map((r) => ({ ...r, category: "H", label: "待验假设", summary: r.text || r.claim })),
        ...(bb.findings || []).map((r) => ({ ...r, category: "F", label: "已核验漏洞", summary: `[${r.severity}] ${r.title}: ${r.text || ""}` })),
        ...(bb.reviews || []).map((r) => ({ ...r, category: "R", label: r.verdict === "REJECT" ? "门禁拦截" : "门禁审查", summary: `[${r.stage} · ${r.verdict}] ${r.reason}` })),
      ].filter((r) => bbFilter === "ALL" || r.category === bbFilter);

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

        // Status Summary Strip
        h(
          "div",
          {
            style: {
              background: "var(--dsw-alias-bg-layer-2, #f8fafc)",
              border: "1px solid var(--dsw-alias-border-l2, #e2e8f0)",
              borderRadius: "8px",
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
                  borderRadius: "6px",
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

        // Navigation Tabs Bar
        h(
          "div",
          {
            style: {
              display: "flex",
              alignItems: "center",
              gap: "8px",
              borderBottom: "1px solid var(--dsw-alias-border-l2, #e2e8f0)",
              paddingBottom: "8px",
            },
          },
          h(
            Button,
            {
              variant: tab === "board" ? "primary" : "ghost",
              size: "sm",
              onClick: () => setTab("board"),
            },
            `📊 协同任务板 (${verifiedCount}/${tasks.length})`
          ),
          h(
            Button,
            {
              variant: tab === "blackboard" ? "primary" : "ghost",
              size: "sm",
              onClick: () => setTab("blackboard"),
            },
            `🗂️ 证据黑板与原件 (E:${bb.evidence?.length || 0} F:${bb.findings?.length || 0} R:${bb.reviews?.length || 0})`
          ),
          h(
            Button,
            {
              variant: "outline",
              size: "sm",
              style: { marginLeft: "auto" },
              onClick: () => window.dispatchEvent(new CustomEvent("aegis-acl:open")),
              title: "打开命令与参数访问控制策略面板",
            },
            h("span", { style: { marginRight: "4px" } }, "🛡️"),
            "访问控制策略"
          )
        ),

        // Natural Language Guidance Prompt Banner
        h(
          "div",
          {
            style: {
              padding: "10px 14px",
              background: "var(--dsw-alias-bg-layer-2, #f8fafc)",
              border: "1px solid var(--dsw-alias-border-l2, #e2e8f0)",
              borderRadius: "8px",
              fontSize: "12px",
              color: "var(--dsw-alias-label-secondary, #475569)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "8px",
            },
          },
          h(
            "div",
            null,
            h("span", { style: { color: "var(--dsw-alias-state-business-primary, #2563eb)", fontWeight: 600 } }, "💬 自然语言驱动："),
            " 请直接在 Harness ",
            h("strong", { style: { color: "var(--dsw-alias-label-primary, #0f172a)" } }, "主对话框"),
            " 中输入任务目标发起评估（AI 将自主拆解并推进双门禁取证）。",
            h("br"),
            h("span", { style: { color: "var(--dsw-alias-label-tertiary, #94a3b8)", fontSize: "11px" } }, "示例："),
            h(
              "code",
              {
                style: {
                  background: "var(--dsw-alias-bg-layer-1, #ffffff)",
                  padding: "2px 6px",
                  borderRadius: "4px",
                  border: "1px solid var(--dsw-alias-border-l2, #e2e8f0)",
                  color: "var(--dsw-alias-state-success-primary, #059669)",
                  fontSize: "11.5px",
                  fontFamily: "monospace",
                },
              },
              "请对目标 http://192.168.98.129 进行 Web 黑盒渗透测试，发现潜在漏洞并收集证据"
            )
          ),
          h(
            Button,
            {
              variant: "outline",
              size: "sm",
              onClick: () => {
                navigator.clipboard?.writeText("请对目标 http://192.168.98.129 进行 Web 黑盒渗透测试，发现潜在漏洞并收集证据");
                notify("已复制示例提示词，直接粘贴到主对话框发送即可！");
              },
            },
            "📋 复制示例"
          )
        ),

        toast
          ? h(
              "div",
              {
                style: {
                  padding: "8px 12px",
                  borderRadius: "6px",
                  background: "var(--dsw-alias-state-success-layer, #ecfdf5)",
                  border: "1px solid var(--dsw-alias-state-success-border, #a7f3d0)",
                  color: "var(--dsw-alias-state-success-primary, #059669)",
                  fontSize: "12px",
                  fontWeight: 500,
                },
              },
              toast
            )
          : null,

        // TAB 1: STEPS + TASK BOARD
        tab === "board" &&
          h(
            "div",
            { style: { display: "flex", flexDirection: "column", gap: "14px" } },

            // 6-Stage Stepper Track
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
                        borderRadius: "8px",
                        border: `1px solid ${isRun ? "var(--dsw-alias-state-business-primary, #3b82f6)" : isDone ? "var(--dsw-alias-state-success-border, #a7f3d0)" : "var(--dsw-alias-border-l2, #e2e8f0)"}`,
                        background: isRun ? "var(--dsw-alias-state-business-layer, #eff6ff)" : isDone ? "var(--dsw-alias-state-success-layer, #ecfdf5)" : "var(--dsw-alias-bg-layer-2, #f8fafc)",
                        display: "flex",
                        flexDirection: "column",
                        gap: "2px",
                      },
                    },
                    h(
                      "div",
                      { style: { display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "11.5px", fontWeight: 600 } },
                      h("span", { style: { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, st.title || st.id),
                      h(StateDot, { state: isDone ? "done" : isRun ? "ongoing" : "idle", size: 10 })
                    ),
                    h(
                      "div",
                      {
                        style: {
                          fontSize: "10.5px",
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

            // Task Board Header
            h(
              "div",
              { style: { display: "flex", justifyContent: "space-between", alignItems: "center" } },
              h(
                "div",
                { style: { fontSize: "13.5px", fontWeight: 600 } },
                `协同任务板 (${verifiedCount} 已核验 / ${tasks.length} 总任务)`
              ),
              h(
                "div",
                { style: { fontSize: "11.5px", color: "var(--dsw-alias-label-tertiary, #64748b)" } },
                "双门禁：【准入授权门禁】与【准出取证核验门禁】独立把关"
              )
            ),

            // Task Cards List
            tasks.length === 0
              ? h(
                  "div",
                  {
                    style: {
                      padding: "36px 20px",
                      textAlign: "center",
                      color: "var(--dsw-alias-label-tertiary, #64748b)",
                      border: "1px dashed var(--dsw-alias-border-l2, #cbd5e1)",
                      borderRadius: "10px",
                      background: "var(--dsw-alias-bg-layer-2, #f8fafc)",
                    },
                  },
                  h("div", { style: { fontSize: "20px", marginBottom: "6px" } }, "⏳"),
                  h("div", { style: { fontWeight: 600, color: "var(--dsw-alias-label-primary, #334155)" } }, "暂无拆解任务"),
                  h(
                    "div",
                    { style: { fontSize: "12px", marginTop: "4px" } },
                    "在主聊天框输入自然语言目标，AI 将自主分解并向此任务板上报进度"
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
                        borderRadius: "10px",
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
                        h("span", { style: { fontSize: "13.5px", fontWeight: 600 } }, t.title)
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

                    // Card Meta Row: Role, Dependency, Tool, Dual Gates
                    h(
                      "div",
                      {
                        style: {
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          fontSize: "11.5px",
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
                                loadEvidence(t.outputEvidenceIds[0]);
                                setTab("blackboard");
                              }
                            },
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
                          borderRadius: "6px",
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

                    // Bottom Row: Evidence linking and steering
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
                              h("span", { style: { fontSize: "11.5px", color: "var(--dsw-alias-label-tertiary, #64748b)" } }, "关联证据原件:"),
                              (t.outputEvidenceIds || []).map((eid) =>
                                h(
                                  Button,
                                  {
                                    key: eid,
                                    variant: "outline",
                                    size: "sm",
                                    onClick: () => {
                                      loadEvidence(eid);
                                      setTab("blackboard");
                                    },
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
          ),

        // TAB 2: EVIDENCE BLACKBOARD & RAW INSPECTOR
        tab === "blackboard" &&
          h(
            "div",
            {
              style: {
                display: "grid",
                gridTemplateColumns: "380px 1fr",
                gap: "14px",
                minHeight: "460px",
              },
            },
            // Left Column: Items List
            h(
              "div",
              { style: { display: "flex", flexDirection: "column", gap: "6px", overflowY: "auto", paddingRight: "6px" } },
              h(
                "div",
                { style: { display: "flex", gap: "4px", flexWrap: "wrap", marginBottom: "6px" } },
                ["ALL", "E", "F", "O", "H", "R"].map((f) =>
                  h(
                    Button,
                    {
                      key: f,
                      variant: bbFilter === f ? "primary" : "ghost",
                      size: "sm",
                      onClick: () => setBbFilter(f),
                    },
                    f === "ALL" ? "全部" : `${f}#`
                  )
                )
              ),
              allBbRows.length === 0
                ? h("div", { style: { color: "var(--dsw-alias-label-tertiary, #94a3b8)", padding: "16px", textAlign: "center" } }, "黑板暂无此分类记录")
                : allBbRows.map((item) =>
                    h(
                      "div",
                      {
                        key: item.id,
                        onClick: () => item.category === "E" && loadEvidence(item.id),
                        style: {
                          padding: "10px 12px",
                          borderRadius: "8px",
                          border: `1px solid ${selectedEvId === item.id ? "var(--dsw-alias-state-business-primary, #2563eb)" : "var(--dsw-alias-border-l2, #e2e8f0)"}`,
                          background: selectedEvId === item.id ? "var(--dsw-alias-state-business-layer, #eff6ff)" : "var(--dsw-alias-bg-layer-1, #ffffff)",
                          cursor: item.category === "E" ? "pointer" : "default",
                        },
                      },
                      h(
                        "div",
                        { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" } },
                        h(
                          Tag,
                          {
                            tone:
                              item.category === "E"
                                ? "info"
                                : item.category === "F"
                                ? "success"
                                : item.category === "R"
                                ? "danger"
                                : "warning",
                          },
                          `${item.id} · ${item.label}`
                        ),
                        h("span", { style: { fontSize: "11px", color: "var(--dsw-alias-label-tertiary, #94a3b8)" } }, item.role || "")
                      ),
                      h("div", { style: { fontSize: "12px", color: "var(--dsw-alias-label-secondary, #334155)", lineHeight: 1.45 } }, item.summary),
                      item.relPath
                        ? h(
                            "div",
                            { style: { fontSize: "11px", color: "var(--dsw-alias-state-business-primary, #2563eb)", marginTop: "4px", fontWeight: 500 } },
                            `📄 磁盘原件: ${item.relPath}`
                          )
                        : null
                    )
                  )
            ),

            // Right Column: Raw Evidence Inspector
            h(
              "div",
              { style: { display: "flex", flexDirection: "column" } },
              h(
                "div",
                { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" } },
                h(
                  "div",
                  { style: { fontSize: "12.5px", fontWeight: 600 } },
                  evDetail ? `📄 证据原件: ${evDetail.id} (${evDetail.filePath || ""})` : "请在左侧选择 E# 证据条目"
                ),
                evDetail && evDetail.content
                  ? h(
                      Button,
                      {
                        variant: "outline",
                        size: "sm",
                        onClick: () => {
                          navigator.clipboard?.writeText(evDetail.content);
                          notify("证据原文已复制到剪贴板！");
                        },
                      },
                      "📋 复制全文"
                    )
                  : null
              ),
              evDetail?.sha256
                ? h(
                    "div",
                    { style: { fontSize: "11px", color: "var(--dsw-alias-label-tertiary, #64748b)", marginBottom: "8px" } },
                    `SHA-256 完整性指纹: ${evDetail.sha256}`
                  )
                : null,
              h(
                "pre",
                {
                  style: {
                    flex: 1,
                    margin: 0,
                    padding: "14px",
                    borderRadius: "8px",
                    background: "#0f172a",
                    color: "#f1f5f9",
                    border: "1px solid #334155",
                    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                    fontSize: "12px",
                    lineHeight: 1.55,
                    whiteSpace: "pre-wrap",
                    wordBreak: "break-all",
                    overflowY: "auto",
                    maxHeight: "520px",
                  },
                },
                evDetail ? evDetail.content : "尚未选择 E# 证据原件"
              )
            )
          )
      );
    }

    // Injected into DeepSeek Harness conversation header
    function AegisHeaderAction() {
      const [open, setOpen] = useState(false);
      useEffect(() => {
        ensureWideModalStyles();
      }, []);

      return h(
        React.Fragment,
        null,
        h(
          Tooltip,
          { label: "打开 Aegis 安全控制台 (流线 / 任务板 / 准入准出门禁 / 证据黑板)", side: "bottom", delayMs: 400 },
          h(
            Button,
            {
              variant: "outline",
              size: "sm",
              onClick: () => setOpen(true),
            },
            h("span", { style: { marginRight: "4px" } }, "🛡️"),
            "Aegis 安全控制台"
          )
        ),
        open
          ? h(
              Modal,
              {
                open: true,
                className: "aegis-modal-wide",
                title: "🛡️ Aegis 门禁与协同任务控制台",
                description: "6 阶段安全评测流线、准入/准出双重门禁防线与不可篡改证据黑板",
                closeLabel: "关闭",
                onClose: () => setOpen(false),
                footer: h(
                  "div",
                  { style: { display: "flex", justifyContent: "flex-end", width: "100%" } },
                  h(Button, { variant: "primary", size: "sm", onClick: () => setOpen(false) }, "完成")
                ),
              },
              h(AegisConsoleContent, { onClose: () => setOpen(false) })
            )
          : null
      );
    }

    const inject = ["slots"];

    function apply(ctx) {
      ensureWideModalStyles();

      // 仅保留 DeepSeek Harness 会话顶部操作栏入口
      ctx.slots.inject("conversation.session.header.actions", () =>
        ctx.slots.register(
          {
            name: "conversation.session.header.actions",
            id: "aegis-console-header-btn",
            order: 7,
          },
          AegisHeaderAction
        )
      );
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  },
});
