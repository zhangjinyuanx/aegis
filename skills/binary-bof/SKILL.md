---
name: binary-bof
description: "二进制静态逆向与栈溢出调试。触发：从 Web/靶机下载未知 ELF/PE 可执行文件（需提取 ASCII/UTF-16 宽字符、r2/objdump 审计）、检查 checksec、发现格式化字符串（printf 单参数）或堆溢出崩溃（SIGABRT）需定位。"
---

# 二进制逆向与栈溢出调试规范 (Binary Analysis & Stack BOF)

遵循渐进式暴露规范。主文档保持在 100 行内，具体命令与模板查阅 [references/playbooks.md](./references/playbooks.md)。

## 关键触发必做动作
- **先静态后动态**：`file`/`strings`/`checksec`/`objdump` 定位输入点与危险函数，再进 gdb；
- **本地先复现**：任何远程 payload 必须先在本地/隔离副本触发崩溃并测出偏移；
- **原语按成本排序**：栈溢出 → 格式化字符串 → 堆溢出；低成本路径未走透前不碰堆；
- **大输出落盘**：`objdump`/`ROPgadget` 必须重定向到 `work/` 后 `grep`/`head`。

## 1. 作业流程

1. **静态初筛与缓解检查 (Static Triage & Mitigations)**
   - 识别文件架构与格式（`file`）、提取关键字符串（`strings`）、检查安全编译选项（`checksec`，确认 NX/PIE/Canary/ASLR 状态）。
2. **反汇编与危险原语定位 (Disassembly & Sink Audit)**
   - 反汇编核心函数（`objdump -d` / `gdb`），定位无边界拷贝或格式化输入（如 `strcpy`、`gets`、`sprintf`、`recv` 直接入栈缓冲区）。
3. **动态 Fuzzing 与精准偏移测量 (Crash & Offset Discovery)**
   - 使用循环模式字符串（`pwntools` `cyclic`）触发崩溃，在非交互 `gdb -batch` 下读取 `EIP`/`RIP`/`ESP`/`RSP` 寄存器值并反算精准覆盖偏移（`cyclic_find`）。
4. **坏字符排查与跳转地址检索 (Badchars & Gadget Search)**
   - 对比内存转储排查会被截断/改写的字节（常见 `\x00\x0a\x0d`）；
   - 在无 ASLR/PIE 模块中检索 `JMP ESP` / `CALL ESP` 或 ROP gadgets（`ROPgadget` / `objdump`）。
5. **非破坏性 PoC 验证 (Controlled Exploit Verification)**
   - 使用 `pwntools` 组装 `padding + ret_addr + nop_sled + shellcode/rop_chain`，先验证控制流劫持（如精准覆盖返回地址），再验证稳定交互或命令回显。

## 2. 参考手册索引 (Context Pointers)

| 场景与需求 | 参考文档位置 | 核心要点 |
|---|---|---|
| 静态逆向与编译保护检查 | [references/playbooks.md#static-triage](./references/playbooks.md#static-triage) | `file`/`strings -el`/`r2 -q`/`checksec` 快速定性 |
| GDB 非交互崩溃与偏移测量 | [references/playbooks.md#gdb-offset](./references/playbooks.md#gdb-offset) | `cyclic` 生成与 `gdb -batch` 寄存器取证 |
| GDB Python 自动化批处理脚本 | [references/playbooks.md#gdb-scripting](./references/playbooks.md#gdb-scripting) | 动态下断点、内存与返回值免人工自动化转储 |
| 坏字符排查、Gadget 与 pwntools 模板 | [references/playbooks.md#bof-exploit](./references/playbooks.md#bof-exploit) | `JMP ESP` 检索与标准 Python 利用骨架 |
| 微型缓冲区环境变量注入 (Ret2Env) | [references/playbooks.md#ret2env](./references/playbooks.md#ret2env) | 缓冲区空间狭小时通过环境变量放置 Shellcode |
| 自定义 argv[0] 传参突破 | [references/playbooks.md#argv0-control](./references/playbooks.md#argv0-control) | `os.execve` / `exec -a` 突破程序名错位传参 |
| 格式化字符串读写原语 | [references/playbooks.md#format-string](./references/playbooks.md#format-string) | `%p` 找偏移、`%n` 改 GOT/返回地址、pwntools `fmtstr_payload` |
| 堆溢出与 glibc 原语 | [references/playbooks.md#heap-overflow](./references/playbooks.md#heap-overflow) | RC=134 判据、tcache poisoning、版本选型与止损线 |

## 3. 作业红线
- **堆利用预算纪律**：堆溢出先固定「RC=134 + malloc/free 调用 + libc 版本」三项实证；15 分钟内拿不到 libc/heap 泄露或 glibc ≥2.34 无现成 FSOP 链时立即止损，登记「已确认、未利用」，严禁盲试偏移。
- **反汇编与 Gadget 检索严禁刷屏**：`objdump`、`ROPgadget`、`readelf` 等大输出命令**必须重定向写入 `work/` 下文件后再按需 `grep`/`head` 检索**，严禁直接向终端倾倒千行文本撑爆上下文触发频繁压缩失忆；远端基址/布局探测尽量合并为单次复合脚本一次回显；
- **应用层守卫快速止损**：若远程服务对超长输入主动回显固定提示文案/ASCII 图、随后有序 `FIN` 断连且服务零延迟秒连（进程未崩溃重启），直接判定为应用层长度守卫而非栈溢出，立即停测 EIP 偏移与 NUL 截断，转而审计口令或交互命令语义；
- 必须先在本地或隔离副本上通过 `gdb` 验证偏移与跳转地址，再对目标服务发送最终 Payload，避免盲目高频打挂远程服务进程；
- 严禁依赖猜测性固定偏移，所有偏移与地址必须由调试器寄存器/内存实证推导。

