# 提取库分域索引（Extracted Library — Domain Index）

> 目标：把 `references/skills-playbooks-extracted/extracted/`（11 个仓库、13,650 个文件）变成**可检索的矿脉**，避免每次从零 `find`/`grep`。
> 原则：**先查索引定位 2~3 个代表文件，再精读改编**；不要通读整库，也不要把整库内容塞进上下文。
>
> ⚠️ **`index.csv` 是抽取前清单，不是磁盘实况**：13,650 行中约 **3,137 行（23%）磁盘不存在**（CyberStrike 3,129 / claude-pentest 2 / communitytools 6），CIS/NIST 段尤甚。按 csv 路径命中后**必须** `test -e` 或 `ls` 复核，严禁直接照抄路径空转。

---

## 1. 一分钟上手

```bash
# 0) 社区路由表：每个 skill 一行 purpose / trigger / use-with（全库最佳入口）
sed -n '1,120p' extracted/communitytools/skills/INDEX.md

# 域清单（按 tier 排序，tier 1 最适合直接淘金）
python3 scripts/mine-extracted.py --summary

# 关键词搜索（路径权重 > 标题 > 正文；只读前 200KB）
python3 scripts/mine-extracted.py --search nosql mongo --limit 10
python3 scripts/mine-extracted.py --search "race condition" --limit 10
python3 scripts/mine-extracted.py --search jwt --domain communitytools:authentication

# 某域下的文件清单
python3 scripts/mine-extracted.py --domain communitytools:server-side --limit 20

# Aegis 技能 → 推荐矿脉
python3 scripts/mine-extracted.py --map
```

等价的 `grep` 兜底（不想跑脚本时）：

```bash
cd references/skills-playbooks-extracted/extracted
grep -rli "nosql" --include=*.md communitytools/skills claude-pentest/plugins strix 2>/dev/null | head
grep -rn "^# " --include=*.md communitytools/skills/injection | head
```

---

## 2. 仓库定位（先选矿，再挖）

| 仓库 | 适合淘什么 | 不适合什么 | 备注 |
| :--- | :--- | :--- | :--- |
| **communitytools** | 结构化「原则 + 场景」手册：injection / server-side / authentication / web-app-logic / system / infrastructure | 大而全的合规清单 | **首选**；`skills/<domain>/reference/scenarios/` 是最细的矿层 |
| **strix** | 现代 Web/API 漏洞单页（实际在 `strix/strix/skills/`：`vulnerabilities/`、`protocols/`、`technologies/`、`frameworks/`、`custom/`） | 传统 AD 仅 1 页，深度靠 communitytools | 条目短、可直接改写；注意 **双重 strix 前缀** |
| **claude-pentest** | 速查表/cheat-sheet/quickstart（JWT、OAuth、GraphQL、注入 payload） | 深度原理 | 适合补 payload 字典与命令 |
| **CyberStrike** | **`attack-*` 16 个单页可执行攻击 skill**（ssti/ssrf/jwt/xxe/smuggling/race…）、OWASP WSTG 4.2（122 条可读）、MITRE ATT&CK、CIS/NIST | CIS/NIST 合规段 | `attack-*` 是 Tier1；WSTG 是测试项清单，不是 CVE 源 |
| **anthropic-cybersecurity-skills** | 防守/DFIR/云安全/威胁情报；**`exploiting-*` 34 个带 `scripts/agent.py`** | 大而全的合规流程 | 攻击链集中在 `exploiting-*` / `performing-*`，可淘 |
| **cai / pentagi** | Agent prompt 模板、编排思路 | 具体漏洞步骤 | 只做参考，不直接抄命令 |
| **PentestGPT / HackingBuddyGPT** | 学术方法/playbook 骨架 | 实战命令 | 低优先 |

---

## 3. Tier 1 矿脉（进攻/黑盒优先）

> 计数口径：**按磁盘 `.md` 实测，含 `scenarios`**（`find <域路径> -name '*.md' | wc -l`），不采信 `index.csv` 的抽取前数字；代表路径统一相对 `extracted/`（行内已带 repo 前缀），复制前仍建议 `test -e`。

| 域 | 文件数 | 代表文件（相对 `extracted/`） | 对应 Aegis 技能 |
| :--- | ---: | :--- | :--- |
| `communitytools:server-side` | 45 | `communitytools/skills/server-side/SKILL.md`、`communitytools/skills/server-side/reference/scenarios/file-upload/extension-bypass.md`、`communitytools/skills/server-side/reference/scenarios/path-traversal/lfi-to-rce.md`、`communitytools/skills/server-side/reference/scenarios/host-header/cache-poisoning-via-host.md`、`communitytools/skills/server-side/reference/scenarios/ssrf/cloud-metadata.md`、`communitytools/skills/server-side/reference/scenarios/ssrf/protocol-exploitation-gopher.md` | `web-rce` / `web-inspect` |
| `communitytools:injection` | 46 | `communitytools/skills/injection/SKILL.md`、`communitytools/skills/injection/reference/scenarios/sql/union-based.md`、`communitytools/skills/injection/reference/scenarios/nosql/mongo-operator-injection.md`、`communitytools/skills/injection/reference/ssti-quickstart.md`、`communitytools/skills/injection/reference/xxe-quickstart.md`、`communitytools/skills/injection/reference/ldap-injection-quickstart.md`、`communitytools/skills/injection/reference/xpath-injection-quickstart.md` | `web-inspect` / `web-rce` |
| `communitytools:authentication` | 62 | `communitytools/skills/authentication/SKILL.md`、`communitytools/skills/authentication/reference/scenarios/password-attacks/*.md`、`communitytools/skills/authentication/reference/scenarios/jwt/alg-confusion.md`、`communitytools/skills/authentication/reference/default-credentials.md`、`communitytools/skills/authentication/reference/ntlm-http-listener.py` | `credential-attack` |
| `communitytools:web-app-logic` | 56 | `communitytools/skills/web-app-logic/reference/scenarios/race-conditions/*.md`、`communitytools/skills/web-app-logic/reference/scenarios/business-logic/parameter-pollution.md`、`communitytools/skills/web-app-logic/reference/scenarios/info-disclosure/backups-and-version-control.md`、`communitytools/skills/web-app-logic/reference/web-cache-poisoning-resources.md`、`communitytools/skills/web-app-logic/reference/web-cache-deception-resources.md` | `web-inspect`（观察：`web-logic-race`） |
| `communitytools:client-side` | 45 | `communitytools/skills/client-side/reference/scenarios/xss/cookie-theft.md`、`communitytools/skills/client-side/reference/csrf-quickstart.md`、`communitytools/skills/client-side/reference/cors-quickstart.md` | `web-inspect#xss-csrf-cors` |
| `communitytools:api-security` | 42 | `communitytools/skills/api-security/reference/scenarios/graphql/introspection-and-bypass.md`、`communitytools/skills/api-security/reference/scenarios/websocket/discovery-and-handshake.md`、`communitytools/skills/api-security/reference/scenarios/rest/owasp-bola-bopla.md` | `api-recon` |
| `communitytools:infrastructure` | 49 | `communitytools/skills/infrastructure/reference/smb-netbios-quickstart.md`、`communitytools/skills/infrastructure/reference/scenarios/smb/null-and-guest-enumeration.md`、`communitytools/skills/infrastructure/reference/scenarios/dns/zone-transfer.md`、`communitytools/skills/infrastructure/reference/scenarios/sniffing/credentials-from-pcap.md`、`communitytools/skills/infrastructure/reference/port-scanning-quickstart.md`、`communitytools/skills/infrastructure/reference/service-enum.md` | `recon` / `service-exploit` / `forensics-stego` |
| `communitytools:system` | 116 | `communitytools/skills/system/reference/format-string-exploitation.md`、`communitytools/skills/system/reference/heap-exploitation.md`、`communitytools/skills/system/reference/scenarios/windows-privesc/*.md`、`communitytools/skills/system/reference/scenarios/linux-privesc/*.md`、`communitytools/skills/system/reference/scenarios/ad/kerberoast.md`、`communitytools/skills/system/reference/scenarios/ad/adcs-esc1.md`、`communitytools/skills/system/reference/scenarios/ad/dcsync.md`（AD 共 42 个场景） | `binary-bof` / `linux-privesc` / `windows-privesc` |
| `communitytools:reconnaissance` | 10 | `communitytools/skills/reconnaissance/reference/scenarios/vhost-enumeration.md`、`communitytools/skills/reconnaissance/reference/scenarios/subdomain-enumeration.md`、`communitytools/skills/reconnaissance/reference/scenarios/api-endpoint-discovery.md` | `recon` / `api-recon` |
| `communitytools:dfir` | 33 | `communitytools/skills/dfir/reference/dfir-principles.md`、`communitytools/skills/dfir/reference/c2-traffic-decryption.md`、`communitytools/skills/dfir/reference/scenarios/log-analysis/webserver-logs.md`、`communitytools/skills/dfir/reference/windows-event-analysis.md` | `log-review` / `forensics-stego` |
| `communitytools:cryptography` | 26 | `communitytools/skills/cryptography/reference/scenarios/rsa-quirks/*.md`、`communitytools/skills/cryptography/reference/scenarios/padding-oracle/*.md`、`communitytools/skills/cryptography/reference/scenarios/weak-rng/*.md` | 观察：`crypto-attack` |
| `communitytools:reverse-engineering` | 26 | `communitytools/skills/reverse-engineering/reference/scenarios/static-analysis/string-extraction.md`、`communitytools/skills/reverse-engineering/reference/scenarios/static-analysis/elf-analysis.md` | `binary-bof` |
| `strix:vulnerabilities` | 30 | `strix/strix/skills/vulnerabilities/authentication_jwt.md`、`strix/strix/skills/vulnerabilities/broken_function_level_authorization.md`、`strix/strix/skills/vulnerabilities/argument_injection.md`、`strix/strix/skills/technologies/active_directory.md`、`strix/strix/skills/frameworks/django.md` | `web-inspect` / `credential-attack` / `windows-privesc` |
| `strix:protocols` | 2 | `strix/strix/skills/protocols/graphql.md`、`strix/strix/skills/protocols/oauth.md` | `api-recon` |
| `claude:injection` | 27 | `claude-pentest/plugins/pentest/skills/pentest/attacks/injection/command-injection/os-command-injection-quickstart.md`、`claude-pentest/plugins/pentest/skills/pentest/attacks/injection/nosql-injection/nosql-injection-quickstart.md` | `web-inspect` / `web-rce` |
| `claude:authentication` | 10 | `claude-pentest/plugins/pentest/skills/pentest/attacks/authentication/jwt/jwt-cheat-sheet.md`、`claude-pentest/plugins/pentest/skills/pentest/attacks/authentication/password-attacks/password-attacks.md` | `credential-attack` |
| `claude:web-applications` | 15 | `claude-pentest/plugins/pentest/skills/pentest/attacks/web-applications/race-conditions/race-conditions-quickstart.md`、`claude-pentest/plugins/pentest/skills/pentest/attacks/web-applications/business-logic/business-logic-quickstart.md` | `web-inspect`（观察：`web-logic-race`） |
| `cyberstrike:attack-*` | 16 | `CyberStrike/.cyberstrike/skill/attack-ssti/SKILL.md`、`CyberStrike/.cyberstrike/skill/attack-ssrf/SKILL.md`、`CyberStrike/.cyberstrike/skill/attack-jwt/SKILL.md`、`CyberStrike/.cyberstrike/skill/attack-xxe/SKILL.md`、`CyberStrike/.cyberstrike/skill/attack-request-smuggling/SKILL.md`、`CyberStrike/.cyberstrike/skill/attack-race-condition/SKILL.md`、`CyberStrike/.cyberstrike/skill/attack-cache-poison/SKILL.md`、`CyberStrike/.cyberstrike/skill/attack-host-header/SKILL.md` | `web-inspect` / `web-rce` / `credential-attack` |
| `communitytools:essential-tools` | 9 | `communitytools/skills/essential-tools/SKILL.md`、`communitytools/skills/essential-tools/reference/essential-skills-quickstart.md`、`communitytools/skills/essential-tools/reference/web-application-attacks.md`、`communitytools/skills/essential-tools/reference/binary-analysis-quickstart.md` | 通用速查（`web-inspect` / `binary-bof` / `recon`） |
| `anthropic:exploiting` | 34 个 skill / 180 文件 | `anthropic-cybersecurity-skills/skills/exploiting-api-injection-vulnerabilities/SKILL.md`、`anthropic-cybersecurity-skills/skills/exploiting-broken-function-level-authorization/SKILL.md`、`anthropic-cybersecurity-skills/skills/exploiting-active-directory-certificate-services-esc1/SKILL.md`（每个 skill 各带 `anthropic-cybersecurity-skills/skills/exploiting-*/scripts/agent.py`；34 个 skill 共 180 文件、其中 102 个 `.md`） | `web-inspect` / `windows-privesc` |
| `cyberstrike:WEB/OWASP_WSTG_4.2` | 122 | `CyberStrike/.cyberstrike/skill/WEB/OWASP_WSTG_4.2/wstg-*/SKILL.md` | 测试项索引（非直接命令） |

> 路径说明：代表路径统一相对 `extracted/<repo>/`（已在行内写全）。四个易踩坑：
> 1. **communitytools 已带 `communitytools/skills/<域>/` 前缀**：落盘为 `extracted/communitytools/skills/<域>/reference/...`；
> 2. **strix 双重前缀**：表中已写 `strix/strix/skills/...`，落盘为 `extracted/strix/strix/skills/...`，不要再补一层；
> 3. **claude 完整前缀**是 `claude-pentest/plugins/pentest/skills/pentest/attacks/...`（两级 `skills` + 一层 `pentest`）；CyberStrike 目录名首字母大写（`CyberStrike/`）；
> 4. `index.csv` 有 23% 幻影行，复制前先 `test -e`。

---

## 4. Tier 2 / 噪声区（按需，不优先）

- **anthropic-cybersecurity-skills**：`skills/exploiting-*`、`skills/analyzing-*`、`skills/hunting-*` 可淘；`skills/building-*`、`detecting-*`、`implementing-*` 多为防守/合规，黑盒渗透优先级低。
- **CyberStrike CIS/NIST**：`CIS_benchmarks/*`（约 5,000 条）与 `NIST/*`（约 1,700 条）是**合规控制项**，只在做加固/审计时查，不要用于漏洞挖掘。
- **cai / pentagi / PentestGPT / HackingBuddyGPT**：prompt 与学术骨架，适合参考编排思路，不直接抄命令。

---

## 5. Aegis 技能 → 矿脉速查

| Aegis 技能 | 首选矿脉 |
| :--- | :--- |
| `recon` | `communitytools:reconnaissance`、`communitytools:infrastructure`、`strix:reconnaissance` |
| `api-recon` | `communitytools:api-security`、`strix:protocols`、`communitytools:techstack-identification` |
| `web-inspect` | `communitytools:injection`、`server-side`、`web-app-logic`、`client-side`、`api-security` |
| `web-rce` | `communitytools:server-side`、`injection`、`reverse-engineering` |
| `credential-attack` | `communitytools:authentication`（含 `default-credentials.md`、`ntlm-http-listener.py`）、`authenticated-session-acquisition` |
| `service-exploit` | `communitytools:infrastructure`、`system` |
| `linux-privesc` / `windows-privesc` | `communitytools:system`（含 `scenarios/ad/` 42 个） |
| `cve-exploit` | `communitytools:cve-poc-generator`、`cve-risk-score`、`strix/strix/skills/custom/dependency_cve_scanning.md`、`claude-pentest/plugins/pentest/skills/cve-testing/` |
| `forensics-stego` | `communitytools:dfir`、`cryptography`、`reverse-engineering` |
| `log-review` | `communitytools:dfir`（`scenarios/log-analysis/` 5 个模板） |
| `binary-bof` | `communitytools:system`、`reverse-engineering` |

---

## 6. 淘金 SOP（4 步，避免通读）

1. **定位域**：`python3 scripts/mine-extracted.py --summary`，按 tier 选 1 个域；
2. **搜关键词**：`--search <term>` 取前 5~10 个候选，优先 `quickstart`/`SKILL.md`/`scenarios`；
3. **精读 2~3 篇**：只读 `适用场景 + Steps + Verifying success + Common pitfalls`，提取「命令 + 判据 + 坑」；
4. **改编落库**：
   - 去掉 Burp/Playwright 等本机没有的流程，换成 `curl`/`ffuf`/`python3` 等价命令；
   - 保留英文命令、flag、错误串，正文用中文；
   - 在 `docs/designs/60-...md` 记录「取材文件 + 改编点 + 已补/未补」；
   - 跑 `bash` 自检锚点/围栏，再 `npm test`。

---

## 7. 边界与合规

- 本库仅用于**授权目标**的测试与防守研究；
- 引用第三方仓库时保留原出处路径，不把整篇内容原样复制进 `skills/`（避免版权与风格污染）；
- 合规/防守类（CIS/NIST/DFIR）与攻击类分开检索，避免把控制项当成利用步骤。
