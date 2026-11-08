---
name: aegis-forensics-stego
description: 多媒体隐写分析、未知格式复合文件分离与虚拟磁盘加密卷（TrueCrypt/VeraCrypt/tcsteg/LUKS）取证。当遇到可疑文件、伪装媒体（MP4/PNG/JPG/WAV）、未引用高熵间隙或需要利用已知口令解密容器时调用。
---

# 隐写分析与加密容器取证规范 (Forensics & Stego)

遵循渐进式暴露规范。主文档保持在 100 行内，具体工具命令与战术 SOP 查阅 [references/playbooks.md](./references/playbooks.md)。

## 1. 作业流程 (4 步标准分析流水线)

```mermaid
flowchart TD
    File["可疑目标文件"] --> S1["① 魔数与结构校验 (file / xxd / exiftool)"]
    S1 --> S2["② 异常间隙与熵探测 (binwalk / MP4 atom / PNG chunk)"]
    S2 --> S3["③ 经典隐写与容器归类 (Stego / Archive / Encrypted Volume)"]
    S3 --> S4["④ 标准化解密与内容提取 (tcplay / cryptsetup / 7z / python)"]
```

1. **魔数与结构校验 (File Signature & Metadata)**
   - 若文件来源于 Web 接口下载，分析前必须核验文件尺寸与 Content-Length 是否一致（若下载超时挂起，遵从 Web Inspect 的范围拉取 SOP），严禁对 0 字节文件盲目展开分析；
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
| Python 离线容器解密 | [references/playbooks.md#python-decrypt](./references/playbooks.md#python-decrypt) | 无特权环境下的标准容器扇区解析 |

## 3. 作业红线 (Anti-Rabbit-Hole Guardrails)
- **严禁对空文件开展盲目分析**：取证解密前必须核对真实文件体积，若文件因下载挂起为 0 字节，严禁对其空转执行隐写、挂载或雕刻命令；
- **严禁盲目手搓 AES 穷举**：当获取到口令且发现高熵加密块时，**绝对禁止**擅自假设为“自制 AES-CBC”并编写 sha256 穷举脚本；必须优先匹配标准磁盘加密格式（TrueCrypt/VeraCrypt/LUKS）；
- **严禁深陷音视频频域分析**：当视频文件存在大段未引用数据且明显偏离正常媒体码率时，切勿浪费轮数做音频滤波或频域分析，优先检查是否为混合文件（Hybrid File / tcsteg）。

