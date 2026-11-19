---
name: forensics-stego
description: "隐写分析、加密容器挂载与离线 Hash 破解。触发：遇到 PNG/JPG/MP4/WAV 可疑文件、提取出 MD5/SHA1/SHA256 哈希串、发现高熵未引用间隙、取得容器口令（TrueCrypt/VeraCrypt/tcsteg/LUKS）或获得 PCAP/流量包、内存镜像需还原凭据与文件。"
---

# 隐写分析与加密容器取证规范 (Forensics & Stego)

遵循渐进式暴露规范。主文档保持在 100 行内，具体工具命令与战术 SOP 查阅 [references/playbooks.md](./references/playbooks.md)。

## 关键触发必做动作
- **图干净即止损**：图片首轮完成区块 CRC、`IDAT` 长度校验、`binwalk`、`zsteg` 与 `zbarimg` 后若全部阴性，**立即判定无载荷退出**，严禁继续追加上百种滤镜/ASCII 像素统计；
- **混合加密卷禁手动 `-o` 切块**：`tcsteg`/MP4 内嵌卷直接将**完整原文件**关联 `loop` 后交由 `cryptsetup --tcrypt-hidden` 处理；
- **Hash 优先本地破解**：遇 MD5/SHA1/SHA256 哈希直接用 `john` 跑 `/usr/share/john/password.lst` 与 `/usr/share/wordlists/rockyou.txt`，禁访防爬站。

## 1. 作业流程 (4 步标准分析流水线)

```mermaid
flowchart TD
    File["可疑目标文件"] --> S1["① 魔数与结构校验 (file / xxd / exiftool)"]
    S1 --> S2["② 异常间隙与熵探测 (binwalk / MP4 atom / PNG chunk)"]
    S2 --> S3["③ 经典隐写与容器归类 (Stego / Archive / Encrypted Volume)"]
    S3 --> S4["④ 标准化解密与内容提取 (cryptsetup / tcplay / 7z)"]
```

1. **魔数与结构校验 (File Signature & Metadata)**
   - 若文件来源于 Web 接口下载，分析前必须核验文件尺寸与 Content-Length 是否一致（若下载超时挂起，见 `web-inspect#file-retrieval`），严禁对 0 字节文件盲目展开分析；
   - 使用 `file` 和 `xxd -l 64` 确认真实文件类型（切勿盲信后缀名）；
   - 使用 `exiftool` 检查元数据、注释段（iTXtComment、UserComment、XMP）是否有编码隐藏串。
2. **异常间隙与高熵区探测 (Gap & Entropy Probing)**
   - 使用 `binwalk` 检测追加或嵌套的文件头（ZIP、7z、gzip、ELF）；
   - 对容器格式（如 MP4、AVI、PNG），解析内部块/Atom 布局（如 MP4 `moov`/`stbl` 样本索引 vs `mdat` 数据偏移），定位未被媒体引用的高熵间隙。
3. **经典隐写与容器归类 (Classification)**
   - **载体嵌入卷**：视频/音频外壳中嵌入的 TrueCrypt/VeraCrypt/tcsteg 隐藏卷；
   - **压缩归档伪装**：尾部追加 ZIP/7z/RAR 或多重打包；
   - **传统隐写**：JPG/BMP/WAV 隐写（Steghide、zsteg、LSB）。
4. **标准化解密与证据落盘 (Decryption & Oracle Verification)**
   - 持有密码时，**严格优先调用标准容器工具**解密（`cryptsetup`、`tcplay`、`veracrypt`、`7z`）；
   - 提取文件后，读取明文 Flag/敏感凭据，生成 SHA-256 并落盘 `E#` 证据文件。

## 2. 参考手册索引 (Context Pointers)

| 场景与需求 | 参考文档位置 | 核心要点 |
|---|---|---|
| MP4/视频内嵌加密卷 | [references/playbooks.md#mp4-tcsteg](./references/playbooks.md#mp4-tcsteg) | tcsteg/TrueCrypt 隐藏卷特征与命令行挂载 |
| 容器归档与自动分离 | [references/playbooks.md#carving](./references/playbooks.md#carving) | binwalk / foremost / 7z 免 root 提取 |
| 经典图像与音频隐写 | [references/playbooks.md#classic-stego](./references/playbooks.md#classic-stego) | steghide / zsteg / 元数据编码多层解码 |
| 离线 Hash 识别与破解 | [references/playbooks.md#hash-cracking](./references/playbooks.md#hash-cracking) | 本地 `john` + 字典快打 `Raw-MD5/SHA1/SHA256` |
| PCAP 流量取证与凭据提取 | [references/playbooks.md#pcap-forensics](./references/playbooks.md#pcap-forensics) | `tshark -z` 统计、Basic/表单/FTP 明文、NTLMv2、对象导出 |
| 内存镜像取证 | [references/playbooks.md#memory-forensics](./references/playbooks.md#memory-forensics) | Volatility3 进程/命令行/连接/凭据与 strings 兜底 |

## 3. 作业红线 (Anti-Rabbit-Hole Guardrails)
- **严禁对空文件开展盲目分析**：取证解密前必须核对真实文件体积，若文件因下载挂起为 0 字节，严禁对其空转执行隐写、挂载或雕刻命令；
- **严禁盲目手搓 AES 穷举**：当获取到口令且发现高熵加密块时，**绝对禁止**擅自假设为“自制 AES-CBC”并编写 sha256 穷举脚本；必须优先匹配标准磁盘加密格式（TrueCrypt/VeraCrypt/LUKS）；
- **严禁深陷音视频频域分析**：当视频文件存在大段未引用数据且明显偏离正常媒体码率时，切勿浪费轮数做音频滤波或频域分析，优先检查是否为混合文件（Hybrid File / tcsteg）。

