---
name: binary-audit
description: "二进制缓解审计、GDB 偏移与溢出分析"
---

# 二进制分析与内存边界审计

- **先静态后动态，禁直接裸跑未知样本**：`file` + `pwn checksec` + `strings -a/-el/-eb` + `nm -D`/`objdump` 定架构、防护与危险符号；若 `readelf -h` `.text` 极小而 `.rodata` 巨大疑似加壳。
- **GDB 批处理精准测偏移与信号归因**：`rc=139`(SIGSEGV) 且 `eip/rip` 落入 cyclic 片段⇒溢出可控；`rc=134`(SIGABRT) 需看 stderr 是否 Canary 或 `gdb bt` 在 `malloc/free`（堆）；无库时用 `exec -a`/Python `os.execv` 测 `argv[0]`，Ret2Env 必须在同会话 `getenvaddr` 复算。

```bash
file <BIN> && pwn checksec <BIN>
strings -el -n 6 <BIN> | head -40; nm -D <BIN> 2>/dev/null | grep -E "strcpy|gets|sprintf|system"
python3 -c "from pwn import cyclic; print(cyclic(1000).decode('latin1'))" > /tmp/pat.txt
gdb -batch -ex "r < /tmp/pat.txt" -ex "info registers" -ex "bt" <BIN>
ROPgadget --binary <BIN> --only "jmp|call" | grep -iE "esp|rsp"
```
- **判据**：控制流偏移经 `0x42424242` 精确复验对齐，或确认格式串 `%k$p` 可控、堆损坏位于 `malloc/free`；先本地复现再测远程，堆利用超时 10 分钟未拿泄露即止损。

