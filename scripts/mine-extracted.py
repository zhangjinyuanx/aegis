#!/usr/bin/env python3
"""Mine the extracted skills/playbooks library.

Usage:
  python3 scripts/mine-extracted.py --summary          # domain counts (pentest-relevant first)
  python3 scripts/mine-extracted.py --list             # list domains
  python3 scripts/mine-extracted.py --domain injection # list files in a domain
  python3 scripts/mine-extracted.py --search nosql mongo --limit 15
  python3 scripts/mine-extracted.py --search "jwt alg" --domain authentication

Design: index.csv is the fast path; file headings/body are read lazily and capped,
so a search over ~13k entries stays in seconds and never floods the terminal.
"""
import argparse
import csv
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "references", "skills-playbooks-extracted"))
EXTRACTED = os.path.join(ROOT, "extracted")
INDEX = os.path.join(ROOT, "index.csv")

# Repos that are useful for offensive black-box mining, in priority order.
TIER1_REPOS = {"communitytools", "strix", "claude-pentest"}
TIER2_REPOS = {"anthropic-cybersecurity-skills"}
TIER3_REPOS = {"CyberStrike"}
NOISE_REPOS = {"pentagi", "cai", "PentestGPT", "HackingBuddyGPT"}

SKILL_MAP = {
    "recon": ["communitytools:reconnaissance", "communitytools:infrastructure", "strix:reconnaissance"],
    "api-recon": ["communitytools:api-security", "strix:protocols", "communitytools:techstack-identification"],
    "web-inspect": ["communitytools:injection", "communitytools:server-side", "communitytools:web-app-logic",
                    "communitytools:client-side", "communitytools:api-security"],
    "web-rce": ["communitytools:server-side", "communitytools:injection", "communitytools:reverse-engineering"],
    "credential-attack": ["communitytools:authentication", "communitytools:authenticated-session-acquisition",
                          "communitytools:protect-with-password"],
    "service-exploit": ["communitytools:infrastructure", "communitytools:system"],
    "linux-privesc": ["communitytools:system"],
    "windows-privesc": ["communitytools:system"],
    "cve-exploit": ["communitytools:cve-poc-generator", "communitytools:cve-risk-score", "cyberstrike:WEB/OWASP_WSTG_4.2"],
    "forensics-stego": ["communitytools:dfir", "communitytools:cryptography", "communitytools:reverse-engineering"],
    "log-review": ["communitytools:dfir", "communitytools:incident-response"],
    "binary-bof": ["communitytools:system", "communitytools:reverse-engineering"],
}


def read_index():
    with open(INDEX, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def norm_domain(repo, path):
    p = path.replace("\\", "/")
    if repo == "communitytools" and p.startswith("skills/"):
        return "communitytools:" + p.split("/")[1]
    if repo == "strix":
        m = re.match(r"(?:strix/)?skills/([^/]+)/", p)
        return "strix:" + m.group(1) if m else "strix:other"
    if repo == "claude-pentest":
        m = (re.match(r"plugins/pentest/skills/pentest/attacks/([^/]+)/", p)
             or re.match(r"plugins/pentest/skills/([^/]+)/", p))
        return "claude:" + (m.group(1) if m else "other")
    if repo == "anthropic-cybersecurity-skills":
        m = re.match(r"skills/([^/]+)/", p)
        if m:
            name = m.group(1)
            for pref in ("analyzing", "building", "conducting", "configuring", "deploying", "detecting",
                         "implementing", "auditing", "attacking", "collecting", "correlating", "defending",
                         "hunting", "performing", "testing", "using", "automating", "benchmarking",
                         "bypassing", "containing", "deobfuscating", "enumerating", "exploiting",
                         "extracting", "hardening", "identifying", "investigating", "managing", "mapping",
                         "monitoring", "pivoting", "protecting", "recovering", "responding", "reviewing",
                         "scanning", "securing", "triaging", "validating"):
                if name.startswith(pref):
                    return "anthropic:" + pref
            return "anthropic:other"
    if repo == "CyberStrike":
        if re.match(r"\.cyberstrike/skill/attack-[^/]+/", p):
            return "cyberstrike:attack-*"
        m = re.match(r"\.cyberstrike/skill/([^/]+)/([^/]+)/", p)
        if m:
            return "cyberstrike:" + m.group(1) + "/" + m.group(2)
        m = re.match(r"\.cyberstrike/skill/([^/]+)/", p)
        if m:
            return "cyberstrike:" + m.group(1)
    return repo


def tier(domain):
    repo = domain.split(":", 1)[0]
    if repo in TIER1_REPOS:
        return 1
    if repo in TIER2_REPOS:
        return 2
    if repo in TIER3_REPOS:
        return 3
    return 4


def full_path(repo, path):
    return os.path.join(EXTRACTED, repo, path)


def heading(repo, path):
    full = full_path(repo, path)
    try:
        if os.path.getsize(full) > 300_000:
            return ""
        with open(full, encoding="utf-8", errors="ignore") as f:
            for line in f:
                if line.startswith("# "):
                    return line[2:].strip()[:100]
    except OSError:
        return ""
    return ""


def rows_with_domain():
    out = []
    for r in read_index():
        d = norm_domain(r["repo"], r["path"])
        out.append((r, d))
    return out


def cmd_summary(rows):
    counts = {}
    for r, d in rows:
        counts[d] = counts.get(d, 0) + 1
    ordered = sorted(counts.items(), key=lambda kv: (tier(kv[0]), -kv[1]))
    print(f"{'tier':4} {'count':>6}  domain")
    for d, n in ordered:
        if n < 3:
            continue
        print(f"{tier(d):4} {n:6}  {d}")


def cmd_list(rows):
    domains = sorted({d for _, d in rows})
    for d in domains:
        print(d)


def cmd_domain(rows, name, limit):
    hits = [(r, d) for r, d in rows if d == name]
    for r, d in hits[:limit]:
        print(f"{r['size_kb']:>7}KB  {r['path']}")


def score(text, terms):
    low = text.lower()
    return sum(low.count(t.lower()) for t in terms)


def cmd_search(rows, terms, limit, domain=None):
    scored = []
    missing = 0
    for r, d in rows:
        if domain and d != domain:
            continue
        if r.get("ext") not in (".md", ".py", ".ts", ""):
            continue
        path = r["path"]
        path_score = score(path, terms) * 10
        full = full_path(r["repo"], path)
        try:
            if os.path.getsize(full) > 300_000:
                continue
            with open(full, encoding="utf-8", errors="ignore") as f:
                body = f.read(200_000)
        except OSError:
            missing += 1
            continue
        head = ""
        m = re.search(r"^#\s+(.+)$", body, re.M)
        if m:
            head = m.group(1).strip()[:100]
        body_score = score(body, terms)
        total = path_score + score(head, terms) * 5 + body_score
        if total:
            scored.append((total, d, path, head, body))
    scored.sort(key=lambda x: -x[0])
    for total, d, path, head, _ in scored[:limit]:
        print(f"{total:6}  [{d}]  {path}\n        {head}")
    if missing:
        print(f"[warn] {missing} 个 index.csv 路径磁盘不存在，已跳过（见 references/EXTRACTED-INDEX.md §1）", file=sys.stderr)


def cmd_map():
    for skill, sources in SKILL_MAP.items():
        print(f"{skill:18} <- {', '.join(sources)}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--summary", action="store_true", help="domain counts by tier")
    ap.add_argument("--list", action="store_true", help="list domains")
    ap.add_argument("--domain", help="list files under a domain")
    ap.add_argument("--search", nargs="+", metavar="TERM", help="keyword search")
    ap.add_argument("--map", action="store_true", help="show Aegis skill -> extracted domain mapping")
    ap.add_argument("--limit", type=int, default=20)
    args = ap.parse_args()

    rows = rows_with_domain()
    if args.map:
        cmd_map()
    elif args.summary:
        cmd_summary(rows)
    elif args.list:
        cmd_list(rows)
    elif args.domain:
        cmd_domain(rows, args.domain, args.limit)
    elif args.search:
        cmd_search(rows, args.search, args.limit, args.domain)
    else:
        ap.print_help()


if __name__ == "__main__":
    main()
