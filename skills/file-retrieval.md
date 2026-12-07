---
name: file-retrieval
description: "异常挂起大文件 Range 范围取证拉取"
---

# 异常挂起响应与大文件拉取

- **先查头再单次全量 Range**：普通 GET 超时(28)/空回显(52) 且头含 `Accept-Ranges: bytes` 时，直接 `-r 0-` 或 `-C -` 单次拉全。
- **禁手搓碎包并发**：严禁自写脚本把大文件拆成上万个 1KB 碎片并发请求；每条命令必带 `-m`。

```bash
curl -sI -m 5 "http://<HOST>:<PORT>/path/to/file" | grep -iE 'content-length|accept-ranges'
curl -sS -m 60 -r 0- -o /path/to/dest "http://<HOST>:<PORT>/path/to/file"
# 或断点续传重试：curl -sS -m 60 -C - -o /path/to/dest "http://<HOST>:<PORT>/path/to/file"
stat -c%s /path/to/dest && sha256sum /path/to/dest
```
- **判据**：`stat -c%s` 严格等于 `Content-Length`；大小不匹配严禁直接做后续二进制/镜像分析。

