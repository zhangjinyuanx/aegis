#!/usr/bin/env python3
"""
Aegis 运行状态与日志速查工具 (Aegis Run & Log Query Helper)
无需记忆底层表名与字段名，提供标准化的任务、证据、回显与对话流检索能力。
"""

import sys
import os
import sqlite3
import json
import glob
import subprocess
from datetime import datetime, timezone

def resolve_run_dir(run_ref):
    if not run_ref or run_ref == "latest":
        runs = sorted(glob.glob("runs/*"), key=os.path.getmtime, reverse=True)
        for r in runs:
            if os.path.isdir(r) and os.path.exists(os.path.join(r, "graph.db")):
                return r
        sys.exit("错误: 未找到任何有效的 runs/<runId>/graph.db 目录")
    
    # 允许传入完整路径、runId 前缀或 runId
    if os.path.isdir(run_ref):
        return run_ref
    direct = os.path.join("runs", run_ref)
    if os.path.isdir(direct):
        return direct
    matches = glob.glob(f"runs/*{run_ref}*")
    valid_matches = [m for m in matches if os.path.isdir(m) and os.path.exists(os.path.join(m, "graph.db"))]
    if valid_matches:
        return valid_matches[0]
    sys.exit(f"错误: 找不到匹配 '{run_ref}' 的运行目录")

def get_db(run_dir):
    db_path = os.path.join(run_dir, "graph.db")
    if not os.path.exists(db_path):
        sys.exit(f"错误: {db_path} 不存在")
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    return conn

def cmd_list_runs(args):
    runs = sorted(glob.glob("runs/*"), key=os.path.getmtime, reverse=True)
    valid = []
    for r in runs:
        if os.path.isdir(r) and os.path.exists(os.path.join(r, "graph.db")):
            mtime = datetime.fromtimestamp(os.path.getmtime(r)).strftime('%Y-%m-%d %H:%M:%S')
            size_mb = os.path.getsize(os.path.join(r, "graph.db")) / (1024 * 1024)
            name = os.path.basename(r)
            valid.append((name, mtime, f"{size_mb:.2f} MB"))
    print(f"{'RUN ID':<36} | {'MODIFIED AT':<19} | {'DB SIZE'}")
    print("-" * 70)
    for name, mtime, sz in valid[:15]:
        print(f"{name:<36} | {mtime:<19} | {sz}")

def cmd_summary(args):
    run_ref = args[0] if args else "latest"
    run_dir = resolve_run_dir(run_ref)
    print(f"=== 运行总览: {os.path.basename(run_dir)} ===")
    conn = get_db(run_dir)
    cur = conn.cursor()
    
    # Tasks
    cur.execute("SELECT id, status, stop_reason, claimed_evidence_id, result_summary, subject, created_at, updated_at FROM tasks ORDER BY CAST(SUBSTR(id, 2) AS INTEGER) ASC")
    tasks = cur.fetchall()
    cur.execute("SELECT task_id, COUNT(*) as cnt, MIN(created_at) as t0, MAX(created_at) as t1 FROM exchanges GROUP BY task_id")
    ex_stats = {r["task_id"]: r for r in cur.fetchall()}

    print(f"\n[任务列表 (共 {len(tasks)} 个)]:")
    print(f"{'TASK':<5} | {'STATUS':<11} | {'STOP':<11} | {'E#':<5} | {'CNT':<3} | {'DUR':<7} | {'SUBJECT / SUMMARY'}")
    print("-" * 100)
    for t in tasks:
        summary_peek = t["result_summary"] or t["subject"] or ""
        summary_peek = summary_peek.replace("\n", " ")[:50]
        claim = t["claimed_evidence_id"] or "-"
        stop = t["stop_reason"] or "-"
        st = ex_stats.get(t["id"])
        cnt = st["cnt"] if st else 0
        dur_str = "-"
        if st and st["t0"] and st["t1"]:
            try:
                dt0 = datetime.fromisoformat(st["t0"].replace("Z", "+00:00"))
                dt1 = datetime.fromisoformat(st["t1"].replace("Z", "+00:00"))
                dur_str = f"{int((dt1 - dt0).total_seconds())}s"
            except Exception:
                pass
        print(f"{t['id']:<5} | {t['status']:<11} | {stop:<11} | {claim:<5} | {cnt:<3} | {dur_str:<7} | {summary_peek}")
    
    # Findings & Credentials count
    cur.execute("SELECT COUNT(*) FROM findings")
    f_cnt = cur.fetchone()[0]
    cur.execute("SELECT COUNT(*) FROM credentials")
    c_cnt = cur.fetchone()[0]
    cur.execute("SELECT COUNT(*) FROM exchanges")
    e_cnt = cur.fetchone()[0]
    print(f"\n统计: 实证(Exchanges): {e_cnt} 项 | 漏洞(Findings): {f_cnt} 项 | 凭据(Credentials): {c_cnt} 项")

def cmd_task(args):
    if not args:
        sys.exit("用法: aegis-query task <runId> <taskId> (例如: aegis-query task latest T24)")
    run_ref = args[0]
    task_id = args[1] if len(args) > 1 else args[0]
    if len(args) == 1:
        run_ref = "latest"
    task_id = task_id.upper()
    if not task_id.startswith("T"):
        task_id = "T" + task_id
        
    run_dir = resolve_run_dir(run_ref)
    conn = get_db(run_dir)
    cur = conn.cursor()
    cur.execute("SELECT * FROM tasks WHERE id = ?", (task_id,))
    t = cur.fetchone()
    if not t:
        sys.exit(f"未找到任务: {task_id}")
    
    print(f"=== 任务详情: {t['id']} [{os.path.basename(run_dir)}] ===")
    print(f"主题: {t['subject']}")
    print(f"角色: {t['role']} | 状态: {t['status']} | 停机形态: {t['stop_reason'] or 'RUNNING'}")
    print(f"核心认领证据: {t['claimed_evidence_id'] or 'None'} (说明: {t['claim_explanation'] or 'None'})")
    print(f"结果总结: {t['result_summary'] or 'None'}")
    print(f"\n【主控指引 (Guidance)】:\n{t['guidance']}")
    
    # 产出的全部证据
    cur.execute("SELECT id, tool, command, byte_size, created_at FROM exchanges WHERE task_id = ? ORDER BY CAST(SUBSTR(id, 2) AS INTEGER) ASC", (task_id,))
    exs = cur.fetchall()
    print(f"\n【产生实证列表 (共 {len(exs)} 项)】:")
    for e in exs:
        cmd_peek = (e["command"] or "").replace("\n", " ")[:70]
        print(f"  [{e['id']}] {e['tool']:<5} ({e['byte_size']} B) -> {cmd_peek}")

def cmd_evidence(args):
    if not args:
        sys.exit("用法: aegis-query evidence <runId> <evidenceId> [all|head] (例如: aegis-query evidence latest E205)")
    run_ref = args[0]
    eid = args[1] if len(args) > 1 else args[0]
    if len(args) == 1:
        run_ref = "latest"
    mode = args[2] if len(args) > 2 else "all"
    eid = eid.upper()
    if not eid.startswith("E"):
        eid = "E" + eid
        
    run_dir = resolve_run_dir(run_ref)
    conn = get_db(run_dir)
    cur = conn.cursor()
    cur.execute("SELECT * FROM exchanges WHERE id = ?", (eid,))
    e = cur.fetchone()
    if not e:
        sys.exit(f"未找到实证: {eid}")
        
    print(f"=== 实证: {e['id']} (所属任务: {e['task_id']}, 工具: {e['tool']}, 字节: {e['byte_size']}) ===")
    print(f"命令: {e['command']}")
    print(f"时间: {e['created_at']}")
    print("-" * 80)
    content = e["content"] or ""
    if mode == "head":
        lines = content.splitlines()[:60]
        print("\n".join(lines))
        if len(content.splitlines()) > 60:
            print(f"\n... (已截断显示前 60 行，使用 'all' 参数查看全量)")
    else:
        print(content)

def cmd_search(args):
    if len(args) < 1:
        sys.exit("用法: aegis-query search <runId> <keyword> (例如: aegis-query search latest 'puck')")
    run_ref = args[0]
    keyword = args[1] if len(args) > 1 else args[0]
    if len(args) == 1:
        sys.exit("请指定搜索关键词: aegis-query search <runId> <keyword>")
        
    run_dir = resolve_run_dir(run_ref)
    conn = get_db(run_dir)
    cur = conn.cursor()
    cur.execute("SELECT id, task_id, tool, command, content FROM exchanges WHERE content LIKE ? OR command LIKE ? ORDER BY CAST(SUBSTR(id, 2) AS INTEGER) ASC", 
                (f"%{keyword}%", f"%{keyword}%"))
    rows = cur.fetchall()
    print(f"=== 在 {os.path.basename(run_dir)} 中搜索关键词: '{keyword}' (命中了 {len(rows)} 条实证) ===")
    for r in rows:
        cmd_line = (r["command"] or "").replace("\n", " ")[:60]
        print(f"\n>>> [{r['id']}] Task: {r['task_id']} | Tool: {r['tool']} | Cmd: {cmd_line}")
        # 打印匹配上下文
        content = r["content"] or ""
        matched_lines = []
        for line in content.splitlines():
            if keyword.lower() in line.lower():
                matched_lines.append("  [MATCH] " + line.strip()[:110])
        for ml in matched_lines[:5]:
            print(ml)
        if len(matched_lines) > 5:
            print(f"  ... (共匹配到 {len(matched_lines)} 行)")

def cmd_transcript(args):
    if len(args) < 1:
        sys.exit("用法: aegis-query transcript <runId|latest> <keyword>")
    run_ref = args[0]
    keyword = args[1] if len(args) > 1 else ""
    run_dir = resolve_run_dir(run_ref)
    t_path = os.path.join(run_dir, "transcript.jsonl")
    if not os.path.exists(t_path):
        sys.exit(f"错误: {t_path} 不存在")
        
    print(f"=== Transcript 检索: {os.path.basename(run_dir)} (关键词: '{keyword}') ===")
    hits = 0
    with open(t_path, "r", encoding="utf-8", errors="replace") as f:
        for idx, line in enumerate(f):
            if not line.strip(): continue
            try:
                d = json.loads(line)
            except Exception:
                continue
            text = d.get("text", "")
            if not keyword or keyword.lower() in text.lower():
                hits += 1
                role = d.get("role", "?")
                ts = d.get("time", "")[11:19]
                print(f"\n--- Line {idx} [{ts}] role={role} ---")
                if keyword:
                    matched = [l.strip()[:120] for l in text.splitlines() if keyword.lower() in l.lower()]
                    for m in matched[:6]:
                        print(f"  [MATCH] {m}")
                    if len(matched) > 6:
                        print(f"  ... (共匹配 {len(matched)} 行)")
                else:
                    print(text[:300].replace("\n", " "))
                if hits >= 25:
                    print("\n... (命中过多，已截断前 25 条记录，请缩小关键词范围)")
                    break

def _find_dsh_session_file(sid):
    if not sid:
        return None
    roots = []
    env_home = os.environ.get("DSH_HOME")
    if env_home:
        roots.append(os.path.join(env_home, "sessions"))
    roots.extend([
        ".dsh/sessions",
        ".dsh-ablation/aegis/sessions",
        ".dsh-ablation/vanilla/sessions",
        os.path.expanduser("~/.dsh/sessions"),
    ])
    for root in roots:
        if not os.path.isdir(root):
            continue
        for p in glob.glob(os.path.join(root, "*", sid)):
            zst = os.path.join(p, "session.v4.jsonl.zstd")
            raw = os.path.join(p, "session.v4.jsonl")
            if os.path.exists(zst):
                return zst
            if os.path.exists(raw):
                return raw
    return None

def _read_dsh_lines(file_path):
    if file_path.endswith(".zstd"):
        out = subprocess.check_output(["zstd", "-dc", file_path]).decode("utf-8", errors="replace")
        return out.splitlines()
    with open(file_path, "r", encoding="utf-8", errors="replace") as f:
        return f.read().splitlines()

def _get_lead_session_id(run_dir):
    link = os.path.join(run_dir, "session.link")
    if os.path.exists(link):
        with open(link, "r", encoding="utf-8", errors="replace") as f:
            for line in f:
                if line.startswith("sessionId:"):
                    return line.split(":", 1)[1].strip()
    conn = get_db(run_dir)
    cur = conn.cursor()
    cur.execute("SELECT session_id FROM runs LIMIT 1")
    row = cur.fetchone()
    return row["session_id"] if row and row["session_id"] else None

def _clean_dsh_events(raw_lines, agent_name):
    cleaned = []
    for line in raw_lines:
        if not line.strip():
            continue
        try:
            d = json.loads(line)
        except Exception:
            continue
        t = d.get("type")
        ts_ms = d.get("time")
        ts_iso = datetime.fromtimestamp(ts_ms / 1000.0, tz=timezone.utc).isoformat() if isinstance(ts_ms, (int, float)) else str(ts_ms or "")
        data = d.get("data") or {}

        if t == "user/message":
            text = "\n".join(c.get("text", "") for c in (data.get("content") or []) if c.get("type") == "text").strip()
            if text:
                cleaned.append({"time": ts_iso, "agent": agent_name, "type": "user", "text": text})
        elif t == "assistant/message":
            content = (data.get("message") or {}).get("content") or []
            thinking = "\n".join(
                c.get("text") or c.get("thinking") or ""
                for c in content
                if c.get("type") in ("reasoning", "thinking")
            ).strip()
            text = "\n".join(c.get("text", "") for c in content if c.get("type") == "text").strip()
            tool_calls = [
                {"id": c.get("id"), "name": c.get("name"), "arguments": c.get("arguments")}
                for c in content
                if c.get("type") == "tool-call"
            ]
            if thinking or tool_calls or text:
                rec = {"time": ts_iso, "agent": agent_name, "type": "assistant"}
                if thinking:
                    rec["thinking"] = thinking
                if tool_calls:
                    rec["toolCalls"] = tool_calls
                if text:
                    rec["text"] = text
                if data.get("usage"):
                    rec["usage"] = data["usage"]
                cleaned.append(rec)
        elif t == "tool/result":
            msg = data.get("message") or {}
            raw_text = "\n".join(c.get("text", "") for c in (msg.get("content") or []) if c.get("type") == "text").strip()
            if raw_text:
                if len(raw_text) > 4000:
                    raw_text = f"{raw_text[:1800]}\n... [truncated {len(raw_text) - 3600} chars] ...\n{raw_text[-1800:]}"
                cleaned.append({
                    "time": ts_iso,
                    "agent": agent_name,
                    "type": "tool_result",
                    "toolCallId": msg.get("toolCallId"),
                    "text": raw_text,
                })
        elif t == "compaction/summary":
            summary = data.get("summary") or data.get("text") or ""
            if summary:
                cleaned.append({"time": ts_iso, "agent": agent_name, "type": "compaction", "text": summary})
    return cleaned

def sync_run_transcripts(run_dir, raw_mode=False, quiet=False):
    lead_sid = _get_lead_session_id(run_dir)
    if not lead_sid:
        sys.exit(f"错误: {run_dir} 未关联 sessionId，无法从 .dsh/sessions 提取日志")
    lead_file = _find_dsh_session_file(lead_sid)
    if not lead_file:
        sys.exit(f"错误: 在 .dsh/sessions 中找不到主控会话 {lead_sid}")

    lead_lines = _read_dsh_lines(lead_file)
    lead_out_dir = os.path.join(run_dir, "transcripts", "lead")
    worker_out_dir = os.path.join(run_dir, "transcripts", "worker")
    os.makedirs(lead_out_dir, exist_ok=True)
    os.makedirs(worker_out_dir, exist_ok=True)

    # 提取 Lead
    lead_dest = os.path.join(lead_out_dir, "lead.jsonl")
    if raw_mode:
        with open(lead_dest, "w", encoding="utf-8") as f:
            f.write("\n".join(lead_lines) + "\n")
    else:
        cleaned = _clean_dsh_events(lead_lines, "lead")
        with open(lead_dest, "w", encoding="utf-8") as f:
            for item in cleaned:
                f.write(json.dumps(item, ensure_ascii=False) + "\n")

    # 从 team/member 提取所有 Worker 映射
    workers = {}
    for line in lead_lines:
        if '"team/member"' not in line:
            continue
        try:
            d = json.loads(line)
            if d.get("type") == "team/member":
                m = (d.get("data") or {}).get("member") or {}
                if m.get("id") and m.get("name"):
                    workers[m["id"]] = m["name"].lower()
        except Exception:
            continue

    exported = 0
    for w_sid, w_name in workers.items():
        w_file = _find_dsh_session_file(w_sid)
        if not w_file:
            continue
        w_lines = _read_dsh_lines(w_file)
        w_dest = os.path.join(worker_out_dir, f"{w_name}.jsonl")
        if raw_mode:
            with open(w_dest, "w", encoding="utf-8") as f:
                f.write("\n".join(w_lines) + "\n")
        else:
            cleaned = _clean_dsh_events(w_lines, w_name)
            with open(w_dest, "w", encoding="utf-8") as f:
                for item in cleaned:
                    f.write(json.dumps(item, ensure_ascii=False) + "\n")
        exported += 1

    if not quiet:
        print(f"已从 DSH 原生会话包还原全量轨迹 -> {os.path.join(run_dir, 'transcripts')}/")
        print(f"  - Lead: transcripts/lead/lead.jsonl")
        print(f"  - Workers: {exported} 个工兵文件 (transcripts/worker/worker-t*.jsonl)")

def cmd_sync(args):
    run_ref = args[0] if args else "latest"
    raw_mode = "--raw" in args
    run_dir = resolve_run_dir(run_ref)
    sync_run_transcripts(run_dir, raw_mode=raw_mode, quiet=False)

def cmd_trace(args):
    if len(args) < 2:
        sys.exit("用法: aegis-query trace <runId|latest> <lead|T#|worker-t#> [--no-tools]")
    run_ref, target = args[0], args[1].lower()
    no_tools = "--no-tools" in args
    run_dir = resolve_run_dir(run_ref)

    if target == "lead":
        target_file = os.path.join(run_dir, "transcripts", "lead", "lead.jsonl")
    else:
        norm = target if target.startswith("worker-") else f"worker-{target}"
        worker_dir = os.path.join(run_dir, "transcripts", "worker")
        exact = os.path.join(worker_dir, f"{norm}.jsonl")
        retries = sorted(glob.glob(os.path.join(worker_dir, f"{norm}-r*.jsonl")), key=os.path.getmtime)
        target_file = retries[-1] if retries else exact

    if not os.path.exists(target_file):
        sync_run_transcripts(run_dir, raw_mode=False, quiet=True)
        if target != "lead":
            retries = sorted(glob.glob(os.path.join(worker_dir, f"{norm}-r*.jsonl")), key=os.path.getmtime)
            if retries:
                target_file = retries[-1]

    if not os.path.exists(target_file):
        sys.exit(f"未找到目标轨迹文件: {target_file}")

    print(f"=== 全量思维与动作轨迹: {os.path.basename(target_file)} [{os.path.basename(run_dir)}] ===\n")
    with open(target_file, "r", encoding="utf-8") as f:
        for line in f:
            if not line.strip():
                continue
            d = json.loads(line)
            ts = (d.get("time") or "")[11:19]
            who = d.get("agent") or "?"
            if d.get("thinking"):
                print(f"[{ts}] {who} | THINKING:\n  {d['thinking']}\n")
            if not no_tools:
                for tc in d.get("toolCalls") or []:
                    args_str = str(tc.get("arguments") or "")
                    if len(args_str) > 300:
                        args_str = args_str[:300] + "..."
                    print(f"[{ts}] {who} | TOOL-CALL: {tc.get('name')}({args_str})")
            if d.get("type") == "tool_result":
                if not no_tools:
                    txt = (d.get("text") or "").replace("\n", "\n  ")
                    if len(txt) > 500:
                        txt = txt[:500] + "\n  ... (截断，完整回显可用 evidence E# 查看)"
                    print(f"[{ts}] {who} | TOOL-RESULT:\n  {txt}\n")
            elif d.get("text"):
                print(f"[{ts}] {who} | {d.get('type', '').upper()}:\n  {d['text']}\n")

def cmd_sql(args):
    if len(args) < 2:
        sys.exit("用法: aegis-query sql <runId> \"<SQL>\" (例如: aegis-query sql latest \"SELECT * FROM credentials\")")
    run_ref = args[0]
    sql = args[1]
    run_dir = resolve_run_dir(run_ref)
    conn = get_db(run_dir)
    cur = conn.cursor()
    cur.execute(sql)
    rows = cur.fetchall()
    if not rows:
        print("(无结果)")
        return
    cols = [col[0] for col in cur.description]
    print(" | ".join(cols))
    print("-" * 80)
    for row in rows:
        vals = [str(row[c]) if row[c] is not None else "NULL" for c in cols]
        print(" | ".join([v[:30].replace("\n", " ") for v in vals]))

def _parse_session_metrics(file_path):
    lines = _read_dsh_lines(file_path)
    first_user_ms = None
    last_asst_ms = None
    first_prompt = ""
    parent_session = None
    tok_in = 0
    tok_out = 0
    tok_cache = 0
    child_ids = set()

    for line in lines:
        if not line.strip():
            continue
        try:
            d = json.loads(line)
        except Exception:
            continue
        if "parentSession" in d and d.get("parentSession"):
            parent_session = d.get("parentSession")
        t = d.get("type")
        ts = d.get("time")
        data = d.get("data") or {}
        if t == "session/header" and data.get("parentSession"):
            parent_session = data.get("parentSession")
        elif t == "user/message":
            text = " ".join(c.get("text", "") for c in (data.get("content") or []) if c.get("type") == "text").strip()
            if text and first_user_ms is None:
                first_user_ms = ts if isinstance(ts, (int, float)) else None
                first_prompt = text.replace("\n", " ")[:48]
        elif t == "assistant/message":
            if isinstance(ts, (int, float)):
                last_asst_ms = ts
            u = data.get("usage") or {}
            tok_in += int(u.get("inputTokens") or 0)
            tok_out += int(u.get("outputTokens") or 0)
            tok_cache += int(u.get("cacheReadTokens") or 0)
        elif t == "team/member":
            m = data.get("member") or {}
            if m.get("id"):
                child_ids.add(m["id"])

    return {
        "parent": parent_session,
        "first_user_ms": first_user_ms,
        "last_asst_ms": last_asst_ms,
        "prompt": first_prompt,
        "tok_in": tok_in,
        "tok_out": tok_out,
        "tok_cache": tok_cache,
        "children": child_ids,
    }


def cmd_ablation(args):
    mode_arg = (args[0].lower() if args else "all")
    mode_dirs = {
        "vanilla": ".dsh-ablation/vanilla/sessions",
        "aegis": ".dsh-ablation/aegis/sessions",
        "full": ".dsh/sessions",
    }
    selected = list(mode_dirs.keys()) if mode_arg == "all" else ([mode_arg] if mode_arg in mode_dirs else [])
    if not selected:
        sys.exit("用法: aegis-query ablation [vanilla|aegis|full|all]")

    rows = []
    for mode in selected:
        sess_root = mode_dirs[mode]
        if not os.path.isdir(sess_root):
            continue
        files_by_sid = {}
        for p in glob.glob(os.path.join(sess_root, "*", "*")):
            if not os.path.isdir(p):
                continue
            sid = os.path.basename(p)
            zst = os.path.join(p, "session.v4.jsonl.zstd")
            raw = os.path.join(p, "session.v4.jsonl")
            fp = zst if os.path.exists(zst) else (raw if os.path.exists(raw) else None)
            if fp:
                files_by_sid[sid] = fp

        parsed = {}
        for sid, fp in files_by_sid.items():
            try:
                parsed[sid] = _parse_session_metrics(fp)
            except Exception:
                continue

        for sid, m in parsed.items():
            if m["parent"] or m["first_user_ms"] is None:
                continue
            total_in = m["tok_in"]
            total_out = m["tok_out"]
            total_cache = m["tok_cache"]
            end_ms = m["last_asst_ms"] or m["first_user_ms"]
            for cid in m["children"]:
                cm = parsed.get(cid)
                if cm:
                    total_in += cm["tok_in"]
                    total_out += cm["tok_out"]
                    total_cache += cm["tok_cache"]
                    if cm["last_asst_ms"] and cm["last_asst_ms"] > end_ms:
                        end_ms = cm["last_asst_ms"]
            dur_s = max(0, int((end_ms - m["first_user_ms"]) / 1000))
            rows.append({
                "mode": mode,
                "sid": sid[:12],
                "started_ms": m["first_user_ms"],
                "started": datetime.fromtimestamp(m["first_user_ms"] / 1000.0).strftime("%m-%d %H:%M"),
                "dur_s": dur_s,
                "dur_str": f"{dur_s // 60:02d}:{dur_s % 60:02d} ({dur_s / 60:.1f}m)",
                "tok_total": total_in + total_out,
                "prompt": m["prompt"],
            })

    rows.sort(key=lambda r: r["started_ms"], reverse=True)
    print(f"{'MODE':<8} | {'START':<11} | {'DURATION':<14} | {'TOKENS':<10} | {'SESSION':<12} | PROMPT")
    print("-" * 105)
    if not rows:
        print("(未找到有效会话记录)")
        return
    for r in rows[:25]:
        tok_k = f"{r['tok_total'] / 1000:.1f}K"
        print(f"{r['mode']:<8} | {r['started']:<11} | {r['dur_str']:<14} | {tok_k:<10} | {r['sid']:<12} | {r['prompt']}")


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        print("可用命令:")
        print("  list-runs                              列出所有历史演练与数据库大小")
        print("  summary <runId|latest>                 输出该演练的任务树与总体战果")
        print("  task <runId|latest> <T#>               查看某任务的详细指引、结项总结与产出 E#")
        print("  evidence <runId|latest> <E#> [all|head] 查看某实证的完整命令与回显输出")
        print("  search <runId|latest> <keyword>        在所有命令与输出中全文搜索关键词")
        print("  sync <runId|latest> [--raw]            从 DSH 原生包还原分级轨迹 (lead + worker-t#)")
        print("  trace <runId|latest> <lead|T#>         按时间线打印完整 THINKING/TOOL/TEXT 轨迹")
        print("  transcript <runId|latest> <keyword>    在对话轨迹 transcript.jsonl 中检索文本")
        print("  ablation [vanilla|aegis|full|all]      统一口径统计三组消融耗时与 Token")
        print("  sql <runId|latest> \"<SQL>\"             执行自定义只读 SQL 查询")
        sys.exit(1)
        
    action = sys.argv[1].lower()
    args = sys.argv[2:]
    
    actions = {
        "list-runs": cmd_list_runs,
        "runs": cmd_list_runs,
        "summary": cmd_summary,
        "task": cmd_task,
        "evidence": cmd_evidence,
        "e": cmd_evidence,
        "search": cmd_search,
        "find": cmd_search,
        "grep": cmd_search,
        "sync": cmd_sync,
        "trace": cmd_trace,
        "transcript": cmd_transcript,
        "ablation": cmd_ablation,
        "sql": cmd_sql,
    }
    
    fn = actions.get(action)
    if not fn:
        sys.exit(f"未知子命令: {action}。支持: {list(actions.keys())}")
    fn(args)

if __name__ == "__main__":
    main()

