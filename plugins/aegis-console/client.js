/**
 * @aegis/dsh-plugin-console (Native Primitives Client UI)
 *
 * Aegis 证据黑板与原件检视器 (@aegis/dsh-plugin-console)
 * 纯粹呈现：不可篡改证据室 (Evidence Store) · 磁盘原始报文、漏洞验证链与 SHA-256 完整性指纹
 */
window.__ModuleLoader__.load({
  id: "@aegis/dsh-plugin-console",
  factory(require) {
    const module = { exports: {} };
    const exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const React = require("react");
    const { useState, useEffect, useCallback } = React;
    const { Button, Tooltip, Modal, Tag, Toast, Pill } = require("@deepseek-ai/dsh-client-ui-primitives");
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

    function EvidenceBlackboardContent({ sessionId, selectedId, onClose }) {
      const [data, setData] = useState(null);
      const [toast, setToast] = useState("");
      const [selectedEvId, setSelectedEvId] = useState(selectedId || "E1");
      const [evDetail, setEvDetail] = useState(null);
      const [bbFilter, setBbFilter] = useState("ALL");
      const [overrideRunId, setOverrideRunId] = useState(null);

      // 切换会话时自动回归跟随当前 sessionId，清空历史覆盖视图
      useEffect(() => {
        setOverrideRunId(null);
        setEvDetail(null);
      }, [sessionId]);

      const buildQuery = useCallback(() => {
        if (overrideRunId) return `runId=${encodeURIComponent(overrideRunId)}`;
        if (sessionId) return `sessionId=${encodeURIComponent(sessionId)}`;
        return "";
      }, [overrideRunId, sessionId]);

      const refresh = useCallback(async () => {
        try {
          const q = buildQuery();
          const res = await apiGet(`/state${q ? `?${q}` : ""}`);
          if (res && res.ok) {
            setData(res);
          }
        } catch {}
      }, [buildQuery]);

      useEffect(() => {
        refresh();
        const timer = setInterval(refresh, 1500);
        return () => clearInterval(timer);
      }, [refresh]);

      const loadEvidence = useCallback(async (id) => {
        setSelectedEvId(id);
        try {
          const q = buildQuery();
          const res = await apiGet(`/evidence?id=${encodeURIComponent(id)}${q ? `&${q}` : ""}`);
          if (res && res.ok) setEvDetail(res);
          else setEvDetail({ id, content: res.message || "未找到该证据原件" });
        } catch (e) {
          setEvDetail({ id, content: e.message });
        }
      }, [buildQuery]);

      useEffect(() => {
        if (selectedId) {
          setSelectedEvId(selectedId);
          loadEvidence(selectedId);
        } else if (selectedEvId) {
          loadEvidence(selectedEvId);
        }
      }, [selectedId, loadEvidence]);

      const state = data?.state || {};
      const bb = state.blackboard || { evidence: [], observations: [], hypotheses: [], findings: [], reviews: [] };
      const targetUrl = state.scope?.targetUrl || "未设定目标";

      const notify = (msg) => {
        setToast(String(msg || "操作已完成"));
      };

      const allBbRows = [
        ...(bb.evidence || []).map((r) => ({ ...r, category: "E", label: "证据原件" })),
        ...(bb.observations || []).map((r) => ({ ...r, category: "O", label: "观测记录", summary: r.text || r.summary })),
        ...(bb.hypotheses || []).map((r) => ({ ...r, category: "H", label: "待验假设", summary: r.text || r.claim })),
        ...(bb.findings || []).map((r) => ({ ...r, category: "F", label: "已核验漏洞", summary: `[${r.severity}] ${r.title}: ${r.text || ""}` })),
        ...(bb.reviews || []).map((r) => ({ ...r, category: "R", label: r.verdict === "REJECT" ? "门禁拦截" : "门禁审查", summary: `[${r.stage} · ${r.verdict}] ${r.reason}` })),
      ].filter((r) => bbFilter === "ALL" || r.category === bbFilter);

      return h(
        "div",
        {
          style: {
            display: "flex",
            flexDirection: "column",
            gap: "12px",
            color: "var(--dsw-alias-label-primary, #0f172a)",
            fontSize: "13px",
            maxHeight: "78vh",
            padding: "2px",
          },
        },

        // Top Status Strip
        h(
          "div",
          {
            style: {
              background: "var(--dsw-alias-bg-layer-2, #f8fafc)",
              border: "1px solid var(--dsw-alias-border-l2, #e2e8f0)",
              borderRadius: "var(--dsw-radius-sm, 8px)",
              padding: "8px 14px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "8px",
            },
          },
          h(
            "div",
            { style: { display: "flex", alignItems: "center", gap: "8px" } },
            h(Tag, { tone: "info" }, `证据总数: ${bb.evidence?.length || 0} 条`),
            h(Tag, { tone: "success" }, `漏洞发现: ${bb.findings?.length || 0} 个`),
            h(Tag, { tone: "danger" }, `门禁审查: ${bb.reviews?.length || 0} 条`),
            h(Tag, { tone: "outline" }, `实例: ${state.runId || "-"}`),
            h(Tag, { tone: "warning" }, `靶场: ${targetUrl}`)
          ),
          h(
            "div",
            { style: { display: "flex", alignItems: "center", gap: "8px" } },
            h(
              Button,
              {
                variant: selectedEvId === "PLAYBOOK" ? "primary" : "outline",
                size: "sm",
                onClick: () => {
                  setBbFilter("ALL");
                  loadEvidence("PLAYBOOK");
                },
              },
              "💡 演练知识结晶"
            ),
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
                value: overrideRunId || state.runId || "",
                onChange: (e) => {
                  const val = e.target.value || null;
                  setOverrideRunId(val);
                  setEvDetail(null);
                },
              },
              [
                h("option", { key: "__auto__", value: "" }, sessionId ? "当前会话 (自动)" : "当前实例"),
                ...(data?.recentRuns || []).map((r) => h("option", { key: r, value: r }, `历史: ${r}`)),
              ]
            )
          )
        ),

        toast
          ? h(Toast, { key: toast, text: toast, tone: "success", holdMs: 3600, onDone: () => setToast("") })
          : null,

        // Direct 2-Column Split: Left List + Right Inspector
        h(
          "div",
          {
            style: {
              display: "grid",
              gridTemplateColumns: "380px 1fr",
              gap: "14px",
              height: "calc(78vh - 70px)",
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
              ["ALL", "E", "F", "O", "H", "R", "PLAYBOOK"].map((f) =>
                h(
                  Pill,
                  {
                    key: f,
                    active: f === "PLAYBOOK" ? selectedEvId === "PLAYBOOK" : bbFilter === f,
                    onClick: () => {
                      if (f === "PLAYBOOK") {
                        setBbFilter("ALL");
                        loadEvidence("PLAYBOOK");
                      } else {
                        setBbFilter(f);
                      }
                    },
                    "aria-pressed": f === "PLAYBOOK" ? selectedEvId === "PLAYBOOK" : bbFilter === f,
                  },
                  f === "ALL" ? "全部" : f === "PLAYBOOK" ? "💡 演练结晶" : `${f}#`
                )
              )
            ),
            allBbRows.length === 0
              ? h("div", { style: { color: "var(--dsw-alias-label-tertiary, #94a3b8)", padding: "20px", textAlign: "center" } }, "证据黑板暂无此分类记录")
              : allBbRows.map((item) =>
                  h(
                    "div",
                    {
                      key: item.id,
                      onClick: () => item.category === "E" && loadEvidence(item.id),
                      style: {
                        padding: "10px 12px",
                        borderRadius: "var(--dsw-radius-sm, 8px)",
                        border: `1px solid ${selectedEvId === item.id ? "var(--dsw-alias-state-business-primary, #2563eb)" : "var(--dsw-alias-border-l2, #e2e8f0)"}`,
                        background: selectedEvId === item.id ? "var(--dsw-alias-state-business-tertiary, #e4edfd)" : "var(--dsw-alias-bg-layer-1, #ffffff)",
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
            { style: { display: "flex", flexDirection: "column", height: "100%" } },
            h(
              "div",
              { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "6px" } },
              h(
                "div",
                { style: { fontSize: "12px", fontWeight: 600 } },
                evDetail?.id === "PLAYBOOK"
                  ? "💡 演练知识结晶 (Candidate Playbook · 已通过去靶机与四门禁检验)"
                  : evDetail
                  ? `📄 证据原件: ${evDetail.id} (${evDetail.filePath || ""})`
                  : "请在左侧选择 E# 证据条目查看原始报文"
              ),
              h(
                "div",
                { style: { display: "flex", gap: "6px" } },
                evDetail?.id === "PLAYBOOK"
                  ? h(
                      Button,
                      {
                        variant: "primary",
                        size: "sm",
                        onClick: async () => {
                          const res = await apiPost("promote_knowledge", { targetSkill: "web-inspect" });
                          if (res && res.ok) {
                            notify("🎉 知识结晶已成功晋升入库 (skills/web-inspect/references/playbooks.md)！");
                            loadEvidence("PLAYBOOK");
                          } else {
                            notify(`晋升失败: ${res?.message || "未知原因"}`);
                          }
                        },
                      },
                      "⭐ 沉淀至技能库 (Promote)"
                    )
                  : null,
                evDetail && evDetail.content
                  ? h(
                      Button,
                      {
                        variant: "outline",
                        size: "sm",
                        onClick: () => {
                          navigator.clipboard?.writeText(evDetail.content);
                          notify("内容已复制到剪贴板！");
                        },
                      },
                      "📋 复制全文"
                    )
                  : null
              )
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
                  borderRadius: "var(--dsw-radius-sm, 8px)",
                  background: "#0f172a",
                  color: "#f1f5f9",
                  border: "1px solid #334155",
                  fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                  fontSize: "12px",
                  lineHeight: "1.55",
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-all",
                  overflowY: "auto",
                },
              },
              evDetail ? evDetail.content : "尚未选择 E# 证据原件"
            )
          )
        )
      );
    }

    function EvidenceBlackboardTrigger({ sessionId }) {
      const [open, setOpen] = useState(false);
      const [targetEvId, setTargetEvId] = useState(null);

      useEffect(() => {
        ensureWideModalStyles();
        const handler = (e) => {
          setOpen(true);
          if (e.detail?.id) {
            setTargetEvId(e.detail.id);
          }
        };
        window.addEventListener("aegis-evidence:open", handler);
        return () => window.removeEventListener("aegis-evidence:open", handler);
      }, []);

      return h(
        React.Fragment,
        null,
        h(
          Tooltip,
          { label: "打开证据黑板与原件检视器 (不可篡改证据室 · 原始报文与哈希)", side: "bottom", delayMs: 400 },
          h(
            Button,
            {
              variant: "outline",
              size: "sm",
              onClick: () => {
                setTargetEvId(null);
                setOpen(true);
              },
            },
            h("span", { style: { marginRight: "4px" } }, "🗂️"),
            "证据黑板"
          )
        ),
        open
          ? h(
              Modal,
              {
                open: true,
                className: WIDE_MODAL_CLASS,
                title: "🗂️ Aegis 证据黑板与原件检视器",
                description: "不可篡改证据室 (Evidence Store) · 磁盘原始报文、漏洞验证链与 SHA-256 完整性指纹",
                closeLabel: "关闭",
                onClose: () => setOpen(false),
                footer: h(
                  "div",
                  { style: { display: "flex", justifyContent: "flex-end", width: "100%" } },
                  h(Button, { variant: "primary", size: "sm", onClick: () => setOpen(false) }, "完成")
                ),
              },
              h(EvidenceBlackboardContent, { sessionId, selectedId: targetEvId, onClose: () => setOpen(false) })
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
            id: "aegis-console-header-btn",
            order: 7,
          },
          EvidenceBlackboardTrigger
        )
      );
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  },
});
