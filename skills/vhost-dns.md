---
name: vhost-dns
description: "虚拟主机 Host 爆破与 DNS 枚举"
---

# 虚拟主机与 DNS 枚举

- **必比基线哈希与长度**：先用不存在域名测基线长度+`sha256sum`；只看长度易被压缩/时间戳干扰。
- **先看低成本线索**：优先从响应头、TLS SAN 证书拿内部主机名；Host 爆破限 5000 词表，连续 ≥20 词全同基线立即止损。

```bash
curl -s -o /tmp/vh_base -w 'code=%{http_code} size=%{size_download}\n' -m 6 -H 'Host: nonexistent.invalid' "http://<HOST>:<PORT>/" && sha256sum /tmp/vh_base
ffuf -noninteractive -u "http://<HOST>:<PORT>/" -H "Host: FUZZ.<DOMAIN>" -w /usr/share/seclists/Discovery/DNS/subdomains-top1million-5000.txt -mc all -fs <BASE_SIZE> -timeout 5 -t 20
openssl s_client -connect <HOST>:<PORT> -servername <DOMAIN> </dev/null 2>/dev/null | openssl x509 -noout -text | grep -A2 'Subject Alternative Name'
dig +short A <DOMAIN>; dig AXFR <DOMAIN> @<NS_IP> | head -40
```
- **判据**：某 Host 状态码与哈希均异于基线，且 `curl` 单发可复现；命中即写 `/etc/hosts`。

