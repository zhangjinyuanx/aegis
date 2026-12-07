---
name: source-backup-leak
description: "源码、备份归档与 VCS 版本库泄露排查"
---

# 源码、备份与 VCS 泄露排查

- **低成本定点先查**：只测状态码/长度不盲下大包；`.git` 404 不代表无 VCS，补测 `.svn/entries`、`.hg/requires`、`.DS_Store`。
- **防拉爆上下文**：克隆优先 `--no-checkout`，只用 `git log -S` / `grep` 检索，禁把整库读进上下文。

```bash
for p in /.git/HEAD /.git/config /.svn/entries /.hg/requires /.DS_Store /.env /config.php.bak /index.php~ /.index.php.swp /backup.zip /www.zip /db.sql; do
  printf '%-18s ' "$p"; curl -s -o /dev/null -w '%{http_code} %{size_download}\n' -m 5 "http://<HOST>:<PORT>$p"
done
# .git 命中后仅只读拉取并检索密钥
git clone --no-checkout "http://<HOST>:<PORT>/.git" /tmp/gitdump 2>&1 | tail -3
git -C /tmp/gitdump log -p --all 2>/dev/null | grep -iE 'secret|token|passwd' | head -15
# 小字典补扫备份后缀（禁止大字典叠 -e）
ffuf -noninteractive -u "http://<HOST>:<PORT>/FUZZ" -w /usr/share/wordlists/dirb/common.txt -e .bak,.old,.zip,.tar.gz,.sql,.swp -mc 200,301,302 -fs <BASE_SIZE> -t 10
```
- **判据**：`.git/HEAD` 含 `ref: refs/heads/` 且 `.git/config` 含 `[core]`；备份文件确为源码或归档。

