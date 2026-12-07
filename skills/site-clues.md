---
name: site-clues
description: "站点语义词根路径化与嵌套索引爬取"
---

# 站点词根路径化与嵌套索引探测

- **词根保留原大小写**：从 `<title>`、注释、提示文本、非模板文件名提取语义词，直接测 `/Token` 与 `/Token/`（禁止全强转小写）。
- **深层单链 `Index of`**：遇到逐级空目录索引，用 `wget -r -np` 一键穿透并筛叶子文件。

```bash
# 词根原大小写与目录/文件双形态试探
for p in <TOKEN_ORIG> <Token_Cap> <token_low>; do
  for s in "" "/"; do
    c=$(curl -s -o /dev/null -w "%{http_code}" -m 5 "http://<HOST>:<PORT>/${p}${s}")
    [ "$c" != "404" ] && echo "$c /${p}${s}"
  done
done
# 同域限深递归提取非 index.html 叶子文件
timeout 45 wget -r -np -nH -l 10 -q --timeout=5 --tries=1 -P /tmp/crawl_out "http://<HOST>:<PORT>/<SUBDIR>/" && find /tmp/crawl_out -type f ! -name "index.html*"
```
- **判据**：返回非 404 新路径（301 需跟进 `Location`）或提取出深层叶子文件。

