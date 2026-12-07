---
name: web-rce
description: "Web 命令注入/文件上传/包含/模板/反序列化到命令执行。触发：参数被拼接到系统命令、存在文件上传点、?file=/page=/template= 等包含参数、模板渲染用户输入、Java/PHP 序列化数据（rO0AB/AC ED/O:）、XML 外部实体入口、webshell 需验证。"
---

# Web 文件链与模板/反序列化 RCE 规范 (Web RCE)

遵循渐进式暴露规范。主文档保持在 100 行内，具体载荷与判据查阅 [references/playbooks.md](./references/playbooks.md)。

## 关键触发必做动作
- **先分清“读取”还是“包含”**：`file_get_contents()`/`readfile()` 只能读文件；只有 `include()`/`require()` 语义才可能升级为执行；
- **上传先过三关**：扩展名、`Content-Type`、文件魔术字节，任一关薄弱即试「双扩展 + 图片头 + 可执行后缀」，并**确认上传目录可被 Web 访问**；
- **日志投毒五条铁律**：一次成型、payload 避开双引号、注意 `short_open_tag`、`file_exists()` 会挡 wrapper、脏日志必须重启服务清空；
- **模板探针四连**：`{{7*7}}`、`${7*7}`、`#{7*7}`、`<%= 7*7 %>` 一组发出，用返回值差异判引擎，再按引擎给 RCE；
- **执行成立即固化通道**：webshell/RCE 验证成功后立刻转 SSH 公钥/反弹 Shell（见 `web-inspect#channel-consolidation`），不在 Web 层反复刷命令。

## 1. 作业流程

1. **入口识别 (Entry Point)**
   - 上传点：`multipart/form-data`、头像/附件/导入接口、文件名可预测；
   - 包含点：`file`/`page`/`path`/`template`/`lang`/`view` 参数，报错含 `include_path`；
   - 模板点：`name`/`message`/`subject`/报表模板；XML 接口：`Content-Type: application/xml`；
   - 序列化点：Cookie/隐藏字段/请求体中的 base64 或二进制魔数。
2. **类型判定 (Classify)**
   - 上传看回显路径与后缀策略；包含看能否读到 `/etc/passwd`；模板看数学探针；序列化看魔数与报错。
3. **绕过与载荷 (Bypass & Payload)**
   - 按判定结果选择双扩展/尾随字符/`.htaccess`/wrapper/日志投毒/实体注入/引擎专用表达式。
4. **执行验证 (Verify)**
   - 必须拿到命令回显、写入文件可见、或带外 DNS/HTTP 命中；**仅“上传成功/页面 200”不算 RCE**。
5. **固化与清理 (Consolidate & Clean)**
   - 固化低延迟通道；删除上传的 webshell/探针文件、还原 `.htaccess`、清理投毒日志（或重启服务）。

## 2. 参考手册索引 (Context Pointers)

| 场景与需求 | 参考文档位置 | 核心要点 |
|---|---|---|
| 命令注入 (Command Injection) | [references/playbooks.md#command-injection](./references/playbooks.md#command-injection) | 分隔符/子 Shell/管道探针、自定义 TCP 协议注入、只读验收 |
| 上传扩展名/内容类型绕过 | [references/playbooks.md#upload-bypass](./references/playbooks.md#upload-bypass) | 双扩展、尾随字符、魔术字节、`.htaccess` |
| 文件包含到 RCE | [references/playbooks.md#lfi-to-rce](./references/playbooks.md#lfi-to-rce) | wrapper、session、`/proc`、过滤器链 |
| 日志投毒 | [references/playbooks.md#log-poisoning](./references/playbooks.md#log-poisoning) | UA 注入、日志路径、引号与短标签陷阱 |
| 模板注入 (SSTI) | [references/playbooks.md#ssti](./references/playbooks.md#ssti) | 四连探针、引擎识别、按引擎 RCE |
| XXE 实体注入 | [references/playbooks.md#xxe](./references/playbooks.md#xxe) | 回显/带外/XInclude/SVG/文件型 |
| 反序列化识别 | [references/playbooks.md#deserialization](./references/playbooks.md#deserialization) | PHP/Java/.NET/Python 魔数与利用前提 |
| webshell 验证与清理 | [references/playbooks.md#webshell-verify](./references/playbooks.md#webshell-verify) | 执行判据、通道固化、残留清理 |

## 3. 作业红线
- 严禁「上传成功即宣称 webshell 执行成功」，必须有命令回显或写入内容可读；
- 严禁在生产目录长期留马：验证后立即删除，或改用一次性只读 PoC；
- 严禁盲跑全量 gadget 链（`ysoserial`/`phpggc` 已装，但必须先确认目标依赖与链匹配），无反序列化源码/依赖证据时只做识别与上报；
- 严禁对同一上传点反复上传不同 shell 触发 AV/EDR（最多 2~3 个变体即止损）。
