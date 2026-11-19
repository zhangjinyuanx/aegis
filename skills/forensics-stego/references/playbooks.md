# 隐写分析与加密容器取证二级战术手册 (Playbooks)

本手册收录在 CTF 杂项、多媒体取证及加密容器解密场景下的实战命令、判断标准与排查 SOP。

---

<a id="mp4-tcsteg"></a>
## 1. MP4 媒体外壳与 TrueCrypt / VeraCrypt 隐藏卷 (tcsteg)

### 1.1 触发指标与原理机理
* **触发特征**：
  * `file` 输出为 `ISO Media, MP4 v2` 或 QuickTime 视频，能正常播放音视频；
  * 解析 MP4 Atom（`moov`/`stbl` 索引 vs `mdat` 数据）发现媒体样本总长度远小于文件尺寸，存在巨额未引用数据；
  * 在前期取证中收集到了独立复杂度较高的口令，且疑似存在伪装加密容器。
* **核心机理**：
  * `tcsteg` 等混合容器工具利用 MP4 规范在文件首部放置 `ftyp`/`free` 数据，同时将标准的 TrueCrypt 隐藏卷头完整保留在偏移 **65536 (`0x10000`)** 处。
  * 整个混合文件本身就是一个可以直接被虚拟磁盘驱动挂载的 TrueCrypt/VeraCrypt 卷！
* **【反直觉红线警告 (Zero Magic Bytes & Zero Manual Offset)】**：
  * **TrueCrypt/VeraCrypt 属于可否认加密（Deniable Encryption），密文状态下绝对没有任何魔数签名（不存在明文 `'TRUE'` 或 `'VERA'` 字符串）！** 它在未解密前完全呈现为高熵随机字节（熵 8.00）。
  * **严禁给 `losetup` 手加 `-o 65536`，也严禁使用从 `mdat` 等非 `0` 偏移截取出的片段文件去挂载！** `cryptsetup --type tcrypt --tcrypt-hidden` 会自动读取 `0x10000` 处的隐藏卷头，并仍以**完整原文件起始位置 `0`** 作为数据区与 `MK offset` 的基准坐标。若手动 `-o 65536` 并去掉 `--tcrypt-hidden`，卷头虽会被误当成偏移 `0` 的普通卷解开（`EXIT=0`），但整个数据区坐标系会全部错位 128 扇区，解出全盘乱码！
  * **唯一有效判据**是先原封不动执行方案 A（完整原文件 + `--tcrypt-hidden` + `sudo`），以退出码及 `blkid`/`mount` 结果作为判定标准。严禁在此类场景下手写 Python 猜解流密码或手工拼接 `plain dm-crypt` 扇区！

### 1.2 标准排查与解密 SOP

#### 方案 A：使用 `cryptsetup` 挂载 (Linux 原生标准)
```bash
# 1. 对【完整原始容器文件】关联空闲 loop 设备（严禁加 -o 偏移，严禁挂载截断片段）
LOOP_DEV=$(sudo losetup -f --show /path/to/<FULL_CONTAINER_FILE>)

# 2. 用无换行单引号口令映射 TrueCrypt 隐藏卷（若失败再试常规卷或追加 --veracrypt，勿乱加 --key-file=-）
printf '%s' '<PASSWORD>' | sudo cryptsetup open --type tcrypt --tcrypt-hidden "$LOOP_DEV" aegis_tcrypt_vol

# 3. 只读挂载到临时目录并读取内容
sudo mkdir -p /mnt/aegis_vol
sudo mount -o ro /dev/mapper/aegis_tcrypt_vol /mnt/aegis_vol
ls -la /mnt/aegis_vol

# 4. 取证完毕后规范卸载
sudo umount /mnt/aegis_vol
sudo cryptsetup close aegis_tcrypt_vol
sudo losetup -d "$LOOP_DEV"
```

#### 方案 B：使用 `tcplay` 挂载
```bash
sudo tcplay -m aegis_vol -d /path/to/<CONTAINER_FILE> -e
# 输入密码后挂载
sudo mount /dev/mapper/aegis_vol /mnt/aegis_vol
```

#### 方案 C：使用 `veracrypt` 命令行
```bash
veracrypt -t --text --non-interactive -p "<PASSWORD>" --protect-hidden=no /path/to/<CONTAINER_FILE> /mnt/aegis_vol
```

### 1.3 成功判据 (Oracle)
* 挂载后的文件系统通常为 FAT16/FAT32，根目录下出现说明文件（如 `winner.txt`、`readme` 或直接的 `flag.txt`），内含反馈网址或通关标志。

---

<a id="carving"></a>
## 2. 容器归档与自动分离 (File Carving)

### 2.1 触发指标
* 文件头魔数异常、文件尾部存在追加数据，或 `strings` 查看到尾部有 `PK`、`7z`、`Rar!` 等归档特征。

### 2.2 操作 SOP
```bash
# 1. binwalk 深度扫描与自动提取
binwalk -Me /path/to/target_file

# 2. foremost 针对性雕刻提取
foremost -i /path/to/target_file -o /tmp/foremost_output/

# 3. 7z 尝试带密码免 root 解包
7z x -p"<PASSWORD>" -o/tmp/unpacked_out /path/to/target_file
```

---

<a id="classic-stego"></a>
## 3. 经典图像与音频隐写 (Steganography)

### 3.1 图片元数据多重编码排查
* **现象**：`exiftool` 提取的 `iTXtComment` 或 `UserComment` 包含形如 `35:31:3a:35...` 的冒号分隔串。
* **解密链**：
  ```bash
  # Hex -> Hex -> Base64 多重解码
  RAW_HEX="35:31:3a:35:33..."
  LEVEL1=$(echo "$RAW_HEX" | tr -d ':' | xxd -r -p)
  LEVEL2=$(echo "$LEVEL1" | tr -d ':' | xxd -r -p)
  FINAL_PW=$(echo "$LEVEL2" | base64 -d)
  echo "Extracted Password: $FINAL_PW"
  ```

### 3.2 Steghide、Zsteg 与二维码扫描
```bash
# 二维码 / 条形码优先用标准 CLI 解码（无需手写解码脚本）
zbarimg -q /path/to/image.png

# Steghide 提取 (针对 JPG / BMP / WAV)
steghide extract -sf /path/to/image.jpg -p "<PASSWORD>"

# Zsteg 提取 (针对 PNG / BMP LSB 隐写)
zsteg -a /path/to/image.png
```

---

<a id="hash-cracking"></a>
## 4. 离线 Hash 识别与本地字典破解

* **定型与红线**：按十六进制长度初筛算法（`32` 位 `Raw-MD5`、`40` 位 `Raw-SHA1`、`64` 位 `Raw-SHA256`）。**严禁请求带验证码/防爬的在线 Hash 查询网站**，优先本地 `john` 离线试探。
* **操作 SOP**：
  ```bash
  printf '%s\n' '<HASH>' > /tmp/hash.txt

  # 1. 小字典毫秒级快打（如 Raw-MD5 / Raw-SHA1 / Raw-SHA256）
  timeout 60 john --format=Raw-MD5 --wordlist=/usr/share/john/password.lst /tmp/hash.txt
  john --show --format=Raw-MD5 /tmp/hash.txt

  # 2. 未命中时直接挂标准大字典 rockyou.txt
  timeout 90 john --format=Raw-MD5 --wordlist=/usr/share/wordlists/rockyou.txt /tmp/hash.txt
  john --show --format=Raw-MD5 /tmp/hash.txt
  ```


---

## 流量包取证与凭据提取 (PCAP Forensics) <a id="pcap-forensics"></a>

### 1. 适用场景
- 任务给出 `.pcap`/`.pcapng`/`.cap` 抓包，或要求还原「谁在什么时候用什么凭据访问了什么」；
- 需要从流量中提取明文口令、哈希、上传/下载的文件。

### 2. 标准排查作业流 (SOP)

```bash
# 1) 先看清单：协议层级、时间跨度、包数（决定后续分析成本）
capinfos <PCAP>
tshark -r <PCAP> -q -z io,phs | head -40

# 2) 抽协议与主机对话（不逐包刷屏）
tshark -r <PCAP> -q -z endpoints,ip | head -30
tshark -r <PCAP> -Y 'http.request' -T fields -e http.host -e http.request.method -e http.request.uri | sort -u | head -50

# 3) HTTP Basic 凭据（Authorization 头 → base64 解码）
tshark -r <PCAP> -Y 'http.authorization' -T fields -e http.authorization | sort -u
tshark -r <PCAP> -Y 'http.authorization' -T fields -e http.authorization | sed 's/^Basic //' | base64 -d

# 4) 表单/JSON 登录（取请求体后 urldecode）
tshark -r <PCAP> -Y 'http.request.method == "POST"' -T fields -e http.file_data \
  | python3 -c 'import sys,urllib.parse; [print(urllib.parse.unquote(l)) for l in sys.stdin]' | head -20

# 5) FTP / Telnet / SMTP 明文
tshark -r <PCAP> -Y 'ftp.request.command' -T fields -e ftp.request.command -e ftp.request.arg | head -30
tshark -r <PCAP> -q -z follow,tcp,ascii,<STREAM_ID> | head -60

# 6) NTLMv2（喂 hashcat -m 5600）
tshark -r <PCAP> -Y 'ntlmssp.auth.username' -T fields \
  -e ntlmssp.auth.username -e ntlmssp.auth.domain \
  -e ntlmssp.ntlmserverchallenge -e ntlmssp.ntlmv2_response | head -10

# 7) 文件雕刻（http/smb/ftp-data/imf）
mkdir -p /tmp/pcap_objs
tshark -r <PCAP> --export-objects http,/tmp/pcap_objs -q
find /tmp/pcap_objs -type f | head -30
# 对导出的二进制再做隐写/归档分析（转 #carving 与 #classic-stego）
```

### 3. 验证判据 (Oracle)
- 凭据类：能还原出完整 `user:pass` 或可被 `hashcat` 识别的哈希串；
- 文件类：导出对象与流量中的 `Content-Type`/`Content-Length` 一致，且 `file` 识别出真实类型；
- 结论需附「流编号 / 时间戳 / 原始字段值」。

### 4. 注意事项与限制
- 大包（>500MB）先按 `-Y` 过滤再 `-T fields`，禁止直接全文 `strings` 刷屏；
- `follow,tcp,ascii` 需要流编号，先 `-z conv,tcp` 或 `-Y` 过滤后取 `tcp.stream`；
- TLS 流量无密钥不可解，不要浪费轮次做证书/密钥猜测；
- 提取到的口令与哈希按凭据登记规范入库，不写入报告正文。

---

## 内存镜像取证 (Memory Forensics) <a id="memory-forensics"></a>

### 1. 适用场景
- 任务提供 `.raw`/`.mem`/`.vmem`/`.dmp` 内存镜像，需要还原进程、网络连接、命令行与凭据；
- 需要判断「是否有恶意进程/计划任务/注入」，或从内存中提取明文口令/哈希。

### 2. 标准排查作业流 (SOP)

```bash
# 0) 先确认镜像类型与可用符号（Volatility 3，命令名为 vol）
vol -f <MEMORY_IMAGE> windows.info 2>&1 | head -30
# 若提示 symbol table not found：联网环境会自动下载；离线则用 -s <SYMBOL_DIR> 指定 symbols 目录

# 1) 进程与命令行（最高产出：命令行常含明文口令/连接串）
vol -f <MEMORY_IMAGE> windows.pslist 2>/dev/null | head -40
vol -f <MEMORY_IMAGE> windows.pstree 2>/dev/null | head -60
vol -f <MEMORY_IMAGE> windows.cmdline 2>/dev/null | grep -Ei 'pass|pwd|user|token|-p ' | head -20

# 2) 网络连接（定位回连/横向目标）
vol -f <MEMORY_IMAGE> windows.netscan 2>/dev/null | head -40

# 3) 凭据类（仅在授权取证场景；输出落盘后离线处理）
vol -f <MEMORY_IMAGE> windows.hashdump 2>/dev/null | head -20
vol -f <MEMORY_IMAGE> windows.lsadump  2>/dev/null | head -30

# 4) 文件与注入
vol -f <MEMORY_IMAGE> windows.filescan 2>/dev/null | head -40
vol -f <MEMORY_IMAGE> windows.malfind  2>/dev/null | head -60

# 5) Linux 镜像
vol -f <MEMORY_IMAGE> linux.pslist 2>/dev/null | head -40
vol -f <MEMORY_IMAGE> linux.bash   2>/dev/null | head -40

# 6) 未知/无符号时的兜底：字符串检索（限关键词，禁止全量刷屏）
strings -a -n 8 <MEMORY_IMAGE> | grep -Ei 'password|passwd|BEGIN .*PRIVATE KEY|token=' | head -30
```

### 3. 验证判据 (Oracle)
- `windows.info` 返回 OS 版本/内核基址（符号可用）；
- 进程/命令行/连接结果能相互印证（同一 PID 对应同一外联 IP）；
- 凭据类输出需能离线复验（哈希可被 `john`/`hashcat` 识别）。

### 4. 注意事项与限制
- 内存镜像通常数 GB，**先 `windows.info`/`pslist` 小步验证**，不要一上来跑全插件；
- 符号表需联网下载或预置 `symbols/` 目录；无符号时先用 `strings` 兜底并如实标注「未做结构化解析」；
- `malfind`/`hashdump` 输出可能很长，必须重定向到 `work/` 后 `grep`；
- 提取的哈希/口令按凭据登记规范入库，不写入报告正文。
