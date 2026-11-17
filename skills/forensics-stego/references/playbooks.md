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

