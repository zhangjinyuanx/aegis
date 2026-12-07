# 隐写分析与加密容器取证二级战术手册 (Playbooks)
> 维护说明：本手册为 Aegis 通用战术参考，命令以本机 Kali 工具链实测为准；修改请同步 SKILL.md 索引与 docs/designs/60-常规渗透测试技能缺漏审计与参考库补全方案.md。

本手册收录在 CTF 杂项、多媒体取证及加密容器解密场景下的实战命令、判断标准与排查 SOP。

---

## 1. MP4 媒体外壳与 TrueCrypt / VeraCrypt 隐藏卷 (tcsteg) <a id="mp4-tcsteg"></a>

### 1. 适用场景
* **触发特征**：
  * `file` 输出为 `ISO Media, MP4 v2` 或 QuickTime 视频，能正常播放音视频；
  * 解析 MP4 Atom（`moov`/`stbl` 索引 vs `mdat` 数据）发现媒体样本总长度远小于文件尺寸，存在巨额未引用数据；
  * 在前期取证中收集到了独立复杂度较高的口令，且疑似存在伪装加密容器。
* **核心机理**：
  * `tcsteg` 等混合容器工具利用 MP4 规范在文件首部放置 `ftyp`/`free` 数据，同时将标准的 TrueCrypt 隐藏卷头完整保留在偏移 **65536 (`0x10000`)** 处。
  * 整个混合文件本身就是一个可以直接被虚拟磁盘驱动挂载的 TrueCrypt/VeraCrypt 卷！

### 2. 标准排查作业流 (SOP)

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

#### 方案 B：使用 `tcplay` 挂载（可选；本机未安装，优先方案 A）
```bash
sudo tcplay -m aegis_vol -d /path/to/<CONTAINER_FILE> -e
# 输入口令后挂载
sudo mount /dev/mapper/aegis_vol /mnt/aegis_vol
```

#### 方案 C：使用 `veracrypt` 命令行（可选；本机未安装，优先方案 A）
```bash
veracrypt -t --text --non-interactive -p "<PASSWORD>" --protect-hidden=no /path/to/<CONTAINER_FILE> /mnt/aegis_vol
```

### 3. 验证判据 (Oracle)
* 挂载后的文件系统通常为 FAT16/FAT32，根目录下出现说明文件（如 `winner.txt`、`readme` 或直接的 `flag.txt`），内含反馈网址或通关标志。
* **唯一有效判据**：原封不动执行方案 A（完整原文件 + `--tcrypt-hidden` + `sudo`），以退出码及 `blkid`/`mount` 结果作为判定标准（严禁以手工偏移解出的结果作为判据，详见 §4 红线）。

### 4. 注意事项与限制
* **来源**：本项目实战（extracted 库无对应矿脉，未做参考库交叉校验），以下判据与红线均为实战结论；来源标注不降低红线约束力。
* **【反直觉红线警告 (Zero Magic Bytes & Zero Manual Offset)】**：
  * **TrueCrypt/VeraCrypt 属于可否认加密（Deniable Encryption），密文状态下绝对没有任何魔数签名（不存在明文 `'TRUE'` 或 `'VERA'` 字符串）！** 它在未解密前完全呈现为高熵随机字节（熵 8.00）。
  * **严禁给 `losetup` 手加 `-o 65536`，也严禁使用从 `mdat` 等非 `0` 偏移截取出的片段文件去挂载！** `cryptsetup --type tcrypt --tcrypt-hidden` 会自动读取 `0x10000` 处的隐藏卷头，并仍以**完整原文件起始位置 `0`** 作为数据区与 `MK offset` 的基准坐标。若手动 `-o 65536` 并去掉 `--tcrypt-hidden`，卷头虽会被误当成偏移 `0` 的普通卷解开（`EXIT=0`），但整个数据区坐标系会全部错位 128 扇区，解出全盘乱码！
  * **唯一有效判据**是先原封不动执行方案 A（完整原文件 + `--tcrypt-hidden` + `sudo`），以退出码及 `blkid`/`mount` 结果作为判定标准。严禁在此类场景下手写 Python 猜解流密码或手工拼接 `plain dm-crypt` 扇区！

---

## 2. 容器归档与自动分离 (File Carving) <a id="carving"></a>

### 1. 适用场景
* 文件头魔数异常、文件尾部存在追加数据，或 `strings` 查看到尾部有 `PK`、`7z`、`Rar!` 等归档特征。

### 2. 标准排查作业流 (SOP)

```bash
# 1. binwalk 深度扫描与自动提取
binwalk -Me /path/to/target_file

# 2. foremost 针对性雕刻提取
foremost -i /path/to/target_file -o /tmp/foremost_output/

# 3. 7z 尝试带口令免 root 解包
7z x -p"<PASSWORD>" -o/tmp/unpacked_out /path/to/target_file
```

### 3. 验证判据 (Oracle)
* `binwalk -Me` 产出 `_<target_file>.extracted/` 目录，且其中产物能被 `file` 识别出真实类型，即判定存在被追加或嵌套的容器；
* `7z x` 退出码为 `0` 且输出目录出现明文文件，即判定口令正确、归档分离成功。

### 4. 注意事项与限制
* 雕刻/解包产物一律落在 `/tmp` 或 `work/` 目录，禁止覆盖原始样本；
* 开展雕刻前必须先核对真实文件体积（0 字节文件不得进入雕刻流程），并按 §1 的判定顺序先排除「混合加密容器」再决定雕刻方向；
* **foremost 默认类型有限**：仅按 `foremost.conf` 默认支持的 jpg/gif/png/bmp/avi/exe/mpg/wav/riff/wmv/mov/pdf/ole/zip/rar/htm/cpp/java 雕刻，tar/gz/7z 等默认不识别；需用 `-t <类型>` 指定或 `-c <自定义conf>` 扩展，未覆盖类型的「0 命中」须再用 `binwalk`/`7z` 复核，不得直接判「无嵌入」。

---

## 3. 经典图像与音频隐写 (Steganography) <a id="classic-stego"></a>

### 1. 适用场景
* **现象**：`exiftool` 提取的 `iTXtComment` 或 `UserComment` 包含形如 `35:31:3a:35...` 的冒号分隔串；
* 载体为 PNG/BMP/JPG/WAV，需按「元数据编码 → 二维码/条码 → LSB 与 steghide」顺序逐层排查。

### 2. 标准排查作业流 (SOP)

#### 步骤 1：图片元数据多重编码解密链
```bash
# Hex -> Hex -> Base64 多重解码
RAW_HEX="35:31:3a:35:33..."
LEVEL1=$(echo "$RAW_HEX" | tr -d ':' | xxd -r -p)
LEVEL2=$(echo "$LEVEL1" | tr -d ':' | xxd -r -p)
FINAL_PW=$(echo "$LEVEL2" | base64 -d)
echo "Extracted Password: $FINAL_PW"
```

#### 步骤 2：二维码、Steghide 与 Zsteg 提取
```bash
# 二维码 / 条形码优先用标准 CLI 解码（无需手写解码脚本）
zbarimg -q /path/to/image.png

# Steghide 提取 (针对 JPG / BMP / WAV / AU)
steghide extract -sf /path/to/image.jpg -p "<PASSWORD>"

# 无已知口令时：先试空口令，再按常见口令循环（单轮限额 7 个，命中即停）
steghide extract -sf /path/to/image.jpg -p "" 2>&1
for pwd in password secret hidden stego test 123456 admin; do
  steghide extract -sf /path/to/image.jpg -p "$pwd" 2>&1 | grep -qi 'extracted' && { echo "SUCCESS: $pwd"; break; }
done

# Zsteg 提取 (针对 PNG / BMP LSB 隐写)
zsteg -a /path/to/image.png
```

### 3. 验证判据 (Oracle)
* 解密链输出可直接使用的口令明文（`Extracted Password:` 行非空）即判定元数据编码命中；
* `zbarimg` 输出可读文本、`zsteg -a` 命中可疑位平面字符串，或 `steghide extract` 提示 `extracted` 且落盘文件能被 `file` 识别出真实类型，均判定隐写载荷存在。

### 4. 注意事项与限制
* 二维码 / 条形码优先用标准 CLI 解码，无需手写解码脚本；
* 上述手段全部阴性即判定「图干净」止损：首轮 `binwalk`/`zsteg`/`zbarimg` 阴性后，严禁继续追加上百种滤镜或 ASCII 像素统计空转；
* `steghide` 覆盖 JPG/BMP/WAV/AU，`zsteg` 面向 PNG/BMP LSB；工具与载体格式不匹配时属探针失误，不得据此判「无隐写」；
* 上述工具全部阴性后，若已安装 `stegoveritas` 可跑一次（LSB/色图/尾随数据一次覆盖）再止损；本机未安装时不作为必跑主路径。

---

## 4. 离线 Hash 识别与本地字典破解 (Offline Hash Identification & Cracking) <a id="hash-cracking"></a>

### 1. 适用场景
* 取得孤立哈希串，需要离线还原明文（通关取证或凭据复用前的准备）；
* **类型歧义**：32 位十六进制既可能是 `Raw-MD5` 也可能是 NTLM（Windows，`hashcat -m 1000`），31 位十六进制常见为 LM；长度只作初筛，须先用 `hashid '<HASH>'`（本机已装）或 `hashcat --example` 定类型，**不得按长度定死算法后空跑再误判「不可破」**；
* **定性与红线**：按十六进制长度初筛算法（`32` 位 `Raw-MD5`、`40` 位 `Raw-SHA1`、`64` 位 `Raw-SHA256`），**严禁请求带验证码/防爬的在线 Hash 查询网站**，优先本地 `john` 离线试探。

### 2. 标准排查作业流 (SOP)

```bash
printf '%s\n' '<HASH>' > /tmp/hash.txt

# 1. 小字典毫秒级快打（如 Raw-MD5 / Raw-SHA1 / Raw-SHA256）
timeout 60 john --format=Raw-MD5 --wordlist=/usr/share/john/password.lst /tmp/hash.txt
john --show --format=Raw-MD5 /tmp/hash.txt

# 2. 未命中时直接挂标准大字典 rockyou.txt
timeout 90 john --format=Raw-MD5 --wordlist=/usr/share/wordlists/rockyou.txt /tmp/hash.txt
john --show --format=Raw-MD5 /tmp/hash.txt

# 3. 32hex 未命中时对照 NTLM 再跑一次（john --format=NT；hashcat 对应 -m 1000）
timeout 60 john --format=NT --wordlist=/usr/share/john/password.lst /tmp/hash.txt
john --show --format=NT /tmp/hash.txt
hashcat -m 1000 '<HASH>' /usr/share/john/password.lst --quiet 2>/dev/null
```

### 3. 验证判据 (Oracle)
* `john --show` 输出 `hash:明文` 形式的结果即判定破解成功，明文可直接用于后续验证；
* 小字典与 `rockyou.txt` 均未命中时，如实登记「本地字典未命中」，不得据此推断该哈希不可破解。

### 4. 注意事项与限制
* **红线**：**严禁请求带验证码/防爬的在线 Hash 查询网站**，优先本地 `john` 离线试探；
* **加盐格式整体入参**：形如 `hash:salt`（如 hashcat `-m 1410 'hash:salt'`）必须哈希与盐一起提交，只喂裸 hash 必然空跑；先确认盐的编码再选 mode；
* 破解出的明文应回源系统/接口做一次认证复核（授权范围内），仅 `john --show` 命中不足以证明该凭据当前仍可用；
* 每次 `john` 调用必须带 `timeout` 上限（小字典 `60s`、`rockyou` `90s`），未命中断言退火，禁止无限期挂跑。

---

## 5. 流量包取证与凭据提取 (PCAP Forensics) <a id="pcap-forensics"></a>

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

## 6. 内存镜像取证 (Memory Forensics) <a id="memory-forensics"></a>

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
