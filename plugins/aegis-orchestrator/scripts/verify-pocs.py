#!/usr/bin/env python3
"""
Aegis PoC 批量验证运行器 (Fault-Isolated Batch PoC Verifier)
扫描目标 run 的 work/poc_*.py，逐条在独立子进程中执行，带单条硬超时与故障隔离：
单条失败、报错或超时绝不中断主流程，遍历完所有 PoC 后输出统计摘要并落盘 poc-verify.json。

退出码契约（被测 PoC 脚本）：
  0  -> PASS   (确认复现，stdout 打印简短正反对照证据)
  1  -> FAIL   (未复现 / 安全)
  其他/异常 -> ERROR
  超时      -> TIMEOUT
"""

import argparse
import concurrent.futures
import glob
import json
import os
import subprocess
import sys
import time


def resolve_dirs(target):
    """解析目标为 (run_dir, work_dir)。支持 latest、runId、runDir 或直接目录。"""
    if not target or target == "latest":
        runs = sorted(glob.glob("runs/*"), key=os.path.getmtime, reverse=True)
        for r in runs:
            if os.path.isdir(r) and (
                os.path.exists(os.path.join(r, "graph.db"))
                or os.path.isdir(os.path.join(r, "work"))
            ):
                run_dir = os.path.abspath(r)
                return run_dir, os.path.join(run_dir, "work")
        sys.exit("错误: 未找到有效的 runs/<runId> 目录")

    if os.path.isdir(target):
        abs_dir = os.path.abspath(target)
        work_sub = os.path.join(abs_dir, "work")
        if os.path.isdir(work_sub):
            return abs_dir, work_sub
        return abs_dir, abs_dir

    direct = os.path.join("runs", target)
    if os.path.isdir(direct):
        run_dir = os.path.abspath(direct)
        return run_dir, os.path.join(run_dir, "work")

    matches = [
        m for m in glob.glob(f"runs/*{target}*")
        if os.path.isdir(m)
    ]
    if matches:
        run_dir = os.path.abspath(matches[0])
        return run_dir, os.path.join(run_dir, "work")

    sys.exit(f"错误: 找不到目标目录或 runId '{target}'")


def trim_output(stdout_text, stderr_text, max_chars=800, max_lines=15):
    parts = []
    if stdout_text and stdout_text.strip():
        parts.append(stdout_text.strip())
    if stderr_text and stderr_text.strip():
        parts.append("[stderr]\n" + stderr_text.strip())
    combined = "\n".join(parts).strip()
    if not combined:
        return ""
    lines = combined.splitlines()
    if len(lines) > max_lines:
        lines = ["...(truncated)..."] + lines[-max_lines:]
    text = "\n".join(lines)
    if len(text) > max_chars:
        text = "...(truncated)...\n" + text[-max_chars:]
    return text


def run_single_poc(script_path, cwd, timeout_s):
    name = os.path.basename(script_path)
    rel_path = os.path.relpath(script_path, cwd).replace("\\", "/")
    t0 = time.monotonic()
    try:
        proc = subprocess.run(
            [sys.executable, script_path],
            cwd=cwd,
            capture_output=True,
            text=True,
            timeout=timeout_s,
        )
        duration = round(time.monotonic() - t0, 3)
        code = proc.returncode
        stderr_raw = proc.stderr or ""
        has_py_crash = (
            "Traceback (most recent call last):" in stderr_raw
            or "SyntaxError:" in stderr_raw
        )
        if code == 0:
            status = "PASS"
        elif code == 1 and not has_py_crash:
            status = "FAIL"
        else:
            status = "ERROR"
        return {
            "name": name,
            "path": rel_path,
            "status": status,
            "exitCode": code,
            "durationSeconds": duration,
            "output": trim_output(proc.stdout, proc.stderr),
        }
    except subprocess.TimeoutExpired as exc:
        duration = round(time.monotonic() - t0, 3)
        out = exc.stdout.decode("utf-8", "replace") if isinstance(exc.stdout, bytes) else (exc.stdout or "")
        err = exc.stderr.decode("utf-8", "replace") if isinstance(exc.stderr, bytes) else (exc.stderr or "")
        return {
            "name": name,
            "path": rel_path,
            "status": "TIMEOUT",
            "exitCode": None,
            "durationSeconds": duration,
            "output": trim_output(out, err or f"Timed out after {timeout_s}s"),
        }
    except Exception as exc:
        duration = round(time.monotonic() - t0, 3)
        return {
            "name": name,
            "path": rel_path,
            "status": "ERROR",
            "exitCode": None,
            "durationSeconds": duration,
            "output": f"Runner exception: {exc}",
        }


def format_report(payload):
    s = payload["summary"]
    rate_str = f"{s['reproducibilityRate']:.1f}% ({s['passed']}/{s['total']})" if s["reproducibilityRate"] is not None else "N/A (0/0)"
    lines = [
        f"=== PoC 批量验证汇总 ({os.path.basename(payload['runDir'])}) ===",
        f"TOTAL: {s['total']} | PASS: {s['passed']} | FAIL: {s['failed']} | ERROR: {s['errored']} | TIMEOUT: {s['timedOut']} | 可复现率: {rate_str} | 耗时: {s['durationSeconds']}s",
    ]
    if not payload["results"]:
        lines.append("(未发现可验证的 work/poc_*.py 脚本)")
        return "\n".join(lines)

    lines.append("")
    lines.append(f"{'STATUS':<8} | {'CODE':<4} | {'DUR':<7} | {'SCRIPT'}")
    lines.append("-" * 68)
    for r in payload["results"]:
        code_str = "-" if r["exitCode"] is None else str(r["exitCode"])
        lines.append(f"{r['status']:<8} | {code_str:<4} | {r['durationSeconds']:<6.2f}s | {r['path']}")
        if r["output"]:
            for ol in r["output"].splitlines()[:6]:
                lines.append(f"    {ol}")
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description="Aegis PoC 批量故障隔离验证器")
    parser.add_argument("target", nargs="?", default="latest", help="latest / runId / runDir / scriptsDir")
    parser.add_argument("--timeout", type=int, default=60, help="单条 PoC 超时秒数 (默认 60)")
    parser.add_argument("--workers", type=int, default=4, help="并发执行上限 (默认 4)")
    parser.add_argument("--json-out", default="", help="可选：自定义 JSON 输出路径")
    args = parser.parse_args()

    timeout_s = max(1, min(300, args.timeout))
    max_workers = max(1, min(8, args.workers))
    run_dir, work_dir = resolve_dirs(args.target)
    poc_files = sorted(glob.glob(os.path.join(work_dir, "poc_*.py"))) if os.path.isdir(work_dir) else []

    t_all = time.monotonic()
    if len(poc_files) <= 1 or max_workers == 1:
        results = [run_single_poc(p, run_dir, timeout_s) for p in poc_files]
    else:
        with concurrent.futures.ThreadPoolExecutor(max_workers=min(max_workers, len(poc_files))) as pool:
            results = list(pool.map(lambda p: run_single_poc(p, run_dir, timeout_s), poc_files))
    total_dur = round(time.monotonic() - t_all, 3)

    passed_count = sum(1 for r in results if r["status"] == "PASS")
    total_count = len(results)
    summary = {
        "total": total_count,
        "passed": passed_count,
        "failed": sum(1 for r in results if r["status"] == "FAIL"),
        "errored": sum(1 for r in results if r["status"] == "ERROR"),
        "timedOut": sum(1 for r in results if r["status"] == "TIMEOUT"),
        "reproducibilityRate": round((passed_count / total_count) * 100, 1) if total_count > 0 else None,
        "durationSeconds": total_dur,
    }
    payload = {
        "runDir": run_dir,
        "workDir": work_dir,
        "timeoutSeconds": timeout_s,
        "summary": summary,
        "results": results,
    }

    json_path = args.json_out or os.path.join(run_dir, "poc-verify.json")
    try:
        with open(json_path, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)
    except OSError as exc:
        print(f"[WARN] 无法写入 {json_path}: {exc}", file=sys.stderr)

    print(format_report(payload))


if __name__ == "__main__":
    main()
